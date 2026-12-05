import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ChatGateway } from '../chat/chat.gateway';
import { EmailService } from '../email/email.service';
import {
  newMessagesTemplate,
  type NewMessagesThread,
} from '../email/templates/new-messages.template';
import { PrismaService } from '../prisma/prisma.service';

const MINUTE = 60_000;

/** How often the sweep runs. */
export const SWEEP_INTERVAL_MS = MINUTE;
/** A message must sit undelivered and unread this long before we email. */
export const NOTIFY_DELAY_MS = 5 * MINUTE;
/**
 * Older messages are never emailed. Also how long one email covers a
 * conversation: while an emailed message stays unread, newer ones in the same
 * conversation wait until this much time has passed since that email.
 */
export const NOTIFY_WINDOW_MS = 24 * 60 * MINUTE;
/** Upper bound on messages looked at per sweep. */
const BATCH_LIMIT = 500;

interface Thread extends NewMessagesThread {
  conversationId: string;
  senderId: string;
  messageIds: string[];
  latestAt: Date;
}

/**
 * Emails people about chat messages that reached none of their devices.
 *
 * The chat client acknowledges every message a signed-in tab receives
 * (POST /conversations/:id/delivered), so a message that is still undelivered
 * and unread after NOTIFY_DELAY_MS means the recipient wasn't around. Each
 * sweep sends one email per recipient covering all such conversations.
 *
 * Safe to run on several instances at once: messages are claimed with a
 * conditional update before sending, so each is emailed at most once. A failed
 * send is logged and not retried, so a broken SMTP setup can't cause an email
 * storm later. Presence (isOnline) is per instance, which is only an extra
 * guard on top of the delivered/read state in the database.
 */
@Injectable()
export class MessageNotificationsService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(MessageNotificationsService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly chat: ChatGateway,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap() {
    // Tests drive sweep() directly; MESSAGE_EMAILS_ENABLED=false switches the
    // timer off (e.g. a local API pointed at a shared database).
    if (this.config.get<string>('NODE_ENV') === 'test') return;
    if (this.config.get<string>('MESSAGE_EMAILS_ENABLED') === 'false') return;
    this.timer = setInterval(() => void this.tick(), SWEEP_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const { emailsSent } = await this.sweep();
      if (emailsSent > 0) {
        this.logger.log(`Sent ${emailsSent} new-message email(s)`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Message notification sweep failed: ${message}`);
    } finally {
      this.running = false;
    }
  }

  async sweep(now = new Date()): Promise<{ emailsSent: number }> {
    const pending = await this.prisma.message.findMany({
      where: {
        readAt: null,
        deliveredAt: null,
        notifiedAt: null,
        createdAt: {
          gt: new Date(now.getTime() - NOTIFY_WINDOW_MS),
          lte: new Date(now.getTime() - NOTIFY_DELAY_MS),
        },
        // The conversation is read-only once the sender's account is gone.
        sender: { deletedAt: null, suspendedAt: null },
      },
      orderBy: { createdAt: 'asc' },
      take: BATCH_LIMIT,
      select: {
        id: true,
        conversationId: true,
        senderId: true,
        body: true,
        createdAt: true,
        sender: { select: { name: true } },
        conversation: {
          select: {
            ownerId: true,
            adopterId: true,
            pet: { select: { name: true } },
          },
        },
      },
    });
    if (pending.length === 0) return { emailsSent: 0 };

    // One thread per conversation and sender (= per conversation and
    // recipient), grouped by recipient. Messages are oldest first, so the
    // last one seen is the newest.
    const byRecipient = new Map<string, Map<string, Thread>>();
    for (const m of pending) {
      const { ownerId, adopterId, pet } = m.conversation;
      const recipientId = m.senderId === ownerId ? adopterId : ownerId;
      const threads = byRecipient.get(recipientId) ?? new Map<string, Thread>();
      byRecipient.set(recipientId, threads);
      const key = threadKey(m.conversationId, m.senderId);
      const thread: Thread = threads.get(key) ?? {
        conversationId: m.conversationId,
        senderId: m.senderId,
        senderName: m.sender.name,
        petName: pet.name,
        count: 0,
        latestBody: m.body,
        url: this.appUrl(`/chat/${m.conversationId}`),
        messageIds: [],
        latestAt: m.createdAt,
      };
      thread.messageIds.push(m.id);
      thread.latestBody = m.body;
      thread.latestAt = m.createdAt;
      threads.set(key, thread);
    }

    const recipients = await this.prisma.user.findMany({
      where: {
        id: { in: [...byRecipient.keys()] },
        deletedAt: null,
        suspendedAt: null,
        emailVerified: true,
        messageEmails: true,
      },
      select: { id: true, email: true, name: true },
    });

    // A block either way ends the conversation, including for messages sent
    // before it.
    const recipientIds = recipients.map((r) => r.id);
    const blocks = await this.prisma.block.findMany({
      where: {
        OR: [
          { blockerId: { in: recipientIds } },
          { blockedId: { in: recipientIds } },
        ],
      },
      select: { blockerId: true, blockedId: true },
    });
    const blockedPairs = new Set(
      blocks.flatMap((b) => [
        `${b.blockerId}:${b.blockedId}`,
        `${b.blockedId}:${b.blockerId}`,
      ]),
    );

    // Conversations already covered by a recent email the recipient hasn't
    // read yet: one email per unread streak, not one per message.
    const covered = await this.prisma.message.findMany({
      where: {
        conversationId: {
          in: [...new Set(pending.map((m) => m.conversationId))],
        },
        readAt: null,
        notifiedAt: { gt: new Date(now.getTime() - NOTIFY_WINDOW_MS) },
      },
      distinct: ['conversationId', 'senderId'],
      select: { conversationId: true, senderId: true },
    });
    const coveredKeys = new Set(
      covered.map((m) => threadKey(m.conversationId, m.senderId)),
    );

    let emailsSent = 0;
    for (const recipient of recipients) {
      if (this.chat.isOnline(recipient.id)) continue;

      const threads: Thread[] = [];
      for (const [key, thread] of byRecipient.get(recipient.id) ?? []) {
        if (coveredKeys.has(key)) continue;
        if (blockedPairs.has(`${recipient.id}:${thread.senderId}`)) continue;
        // Claim before sending so concurrent sweeps can't both email, and so
        // anything read or delivered in the meantime drops out.
        const { count } = await this.prisma.message.updateMany({
          where: {
            id: { in: thread.messageIds },
            notifiedAt: null,
            readAt: null,
            deliveredAt: null,
          },
          data: { notifiedAt: now },
        });
        if (count > 0) threads.push({ ...thread, count });
      }
      if (threads.length === 0) continue;

      threads.sort((a, b) => b.latestAt.getTime() - a.latestAt.getTime());
      const { subject, html } = newMessagesTemplate({
        recipientName: recipient.name,
        threads,
        inboxUrl: this.appUrl('/chat'),
        settingsUrl: this.appUrl('/settings/account'),
      });
      try {
        await this.email.send({ to: recipient.email, subject, html });
        emailsSent += 1;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.error(
          `New-message email to user ${recipient.id} failed: ${message}`,
        );
      }
    }
    return { emailsSent };
  }

  private appUrl(path: string): string {
    const base = (this.config.get<string>('APP_URL') ?? '').replace(/\/$/, '');
    return `${base}${path}`;
  }
}

function threadKey(conversationId: string, senderId: string): string {
  return `${conversationId}:${senderId}`;
}
