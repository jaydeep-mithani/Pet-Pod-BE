import { ChatGateway } from '../../src/chat/chat.gateway';
import {
  MessageNotificationsService,
  NOTIFY_DELAY_MS,
  NOTIFY_WINDOW_MS,
} from '../../src/notifications/message-notifications.service';
import { createTestApp, resetDatabase, type TestApp } from '../utils/test-app';
import { createPet, signup, verifiedUser, type Session } from '../utils/users';

const MINUTE = 60_000;

describe('Message email notifications', () => {
  let t: TestApp;
  let notifications: MessageNotificationsService;
  let owner: Session;
  let adopter: Session;
  let conversationId: string;

  beforeAll(async () => {
    t = await createTestApp();
    await resetDatabase(t.prisma);
    notifications = t.app.get(MessageNotificationsService);
    owner = await verifiedUser(t, { name: 'Olive Owner' });
    adopter = await verifiedUser(t, { name: 'Ada Adopter' });
    const pet = await createPet(owner, { name: 'Biscuit' });
    conversationId = await startConversation(adopter, pet.id);
  });
  afterAll(() => t.close());

  beforeEach(async () => {
    await t.prisma.message.deleteMany();
    t.emails.sent.length = 0;
  });
  afterEach(() => jest.restoreAllMocks());

  async function startConversation(s: Session, petId: string) {
    const res = await s.agent
      .post('/conversations')
      .send({ petId })
      .expect(200);
    return (res.body as { id: string }).id;
  }

  const send = (s: Session, body: string, id = conversationId) =>
    s.agent.post(`/conversations/${id}/messages`).send({ body }).expect(201);

  /** Run a sweep as if `ms` had passed since now. */
  const sweepAfter = (ms: number) =>
    notifications.sweep(new Date(Date.now() + ms));

  const toOwner = () => t.emails.to(owner.email);

  it('emails the recipient once messages sit undelivered and unread', async () => {
    await send(adopter, 'Hi! Is Biscuit still looking for a home?');
    await send(adopter, 'We have a big garden <3');

    // Too fresh: the recipient may still pick it up.
    expect(await sweepAfter(NOTIFY_DELAY_MS - MINUTE)).toEqual({
      emailsSent: 0,
    });

    expect(await sweepAfter(NOTIFY_DELAY_MS + MINUTE)).toEqual({
      emailsSent: 1,
    });
    const [mail] = toOwner();
    expect(mail.subject).toBe('Ada Adopter sent you 2 messages about Biscuit');
    expect(mail.html).toContain(
      `href="http://localhost:5500/chat/${conversationId}"`,
    );
    expect(mail.html).toContain('We have a big garden &lt;3');
    expect(mail.html).toContain(
      'href="http://localhost:5500/settings/account"',
    );
    expect(t.emails.to(adopter.email)).toHaveLength(0);

    // Each message is emailed about once.
    expect(await sweepAfter(NOTIFY_DELAY_MS + 2 * MINUTE)).toEqual({
      emailsSent: 0,
    });
  });

  it('skips messages that were read or reached a device', async () => {
    await send(adopter, 'Read right away');
    await owner.agent.post(`/conversations/${conversationId}/read`).expect(200);
    await send(adopter, 'Delivered to an open tab');
    await owner.agent
      .post(`/conversations/${conversationId}/delivered`)
      .expect(200);

    expect(await sweepAfter(NOTIFY_DELAY_MS + MINUTE)).toEqual({
      emailsSent: 0,
    });
  });

  it('skips recipients who are connected right now', async () => {
    jest
      .spyOn(t.app.get(ChatGateway), 'isOnline')
      .mockImplementation((userId) => userId === owner.id);
    await send(adopter, 'Are you there?');

    expect(await sweepAfter(NOTIFY_DELAY_MS + MINUTE)).toEqual({
      emailsSent: 0,
    });

    // Once they drop off, the still-unread message is emailed.
    jest.restoreAllMocks();
    expect(await sweepAfter(NOTIFY_DELAY_MS + 2 * MINUTE)).toEqual({
      emailsSent: 1,
    });
  });

  it('sends one email per unread streak until the recipient reads', async () => {
    await send(adopter, 'First');
    await sweepAfter(NOTIFY_DELAY_MS + MINUTE);
    expect(toOwner()).toHaveLength(1);

    // The first email is still unread, so no second one.
    await send(adopter, 'Second');
    expect(await sweepAfter(NOTIFY_DELAY_MS + 2 * MINUTE)).toEqual({
      emailsSent: 0,
    });

    // Reading ends the streak; the next message is emailed again.
    await owner.agent.post(`/conversations/${conversationId}/read`).expect(200);
    await send(adopter, 'Third');
    expect(await sweepAfter(NOTIFY_DELAY_MS + 3 * MINUTE)).toEqual({
      emailsSent: 1,
    });
    expect(toOwner()[1].subject).toBe(
      'Ada Adopter sent you a message about Biscuit',
    );
  });

  it('never emails about messages older than the window', async () => {
    await send(adopter, 'Old news');
    await t.prisma.message.updateMany({
      data: { createdAt: new Date(Date.now() - NOTIFY_WINDOW_MS - MINUTE) },
    });
    expect(await notifications.sweep()).toEqual({ emailsSent: 0 });
  });

  it('batches conversations into one email and notifies both sides', async () => {
    const otherPet = await createPet(owner, {
      name: 'Mittens',
      species: 'CAT',
    });
    const second = await startConversation(adopter, otherPet.id);
    await send(adopter, 'About Biscuit');
    await send(adopter, 'About Mittens', second);
    await send(owner, 'Hello from the owner', second);

    expect(await sweepAfter(NOTIFY_DELAY_MS + MINUTE)).toEqual({
      emailsSent: 2,
    });
    const [ownerMail] = toOwner();
    expect(ownerMail.subject).toBe(
      'You have new messages in 2 conversations on Pet Pod',
    );
    // Newest conversation first; the button goes to the inbox.
    expect(ownerMail.html.indexOf('About Mittens')).toBeLessThan(
      ownerMail.html.indexOf('About Biscuit'),
    );
    expect(ownerMail.html).toContain('href="http://localhost:5500/chat"');

    const [adopterMail] = t.emails.to(adopter.email);
    expect(adopterMail.subject).toBe(
      'Olive Owner sent you a message about Mittens',
    );
  });

  describe('preference and account state', () => {
    afterEach(() =>
      owner.agent.patch('/users/me').send({ messageEmails: true }).expect(200),
    );

    it('is on by default and can be switched off in settings', async () => {
      const me = await owner.agent.get('/users/me').expect(200);
      expect((me.body as { messageEmails: boolean }).messageEmails).toBe(true);

      const res = await owner.agent
        .patch('/users/me')
        .send({ messageEmails: false })
        .expect(200);
      expect((res.body as { messageEmails: boolean }).messageEmails).toBe(
        false,
      );
      await owner.agent
        .patch('/users/me')
        .send({ messageEmails: 'nope' })
        .expect(400);

      await send(adopter, 'Anyone home?');
      expect(await sweepAfter(NOTIFY_DELAY_MS + MINUTE)).toEqual({
        emailsSent: 0,
      });
    });

    it('skips unverified recipients and deleted senders', async () => {
      // Unverified: an existing conversation whose owner never verified
      // (verification is only needed to send, not to receive).
      const unverified = await signup(t, { name: 'Una Verified' });
      await t.prisma.user.update({
        where: { id: unverified.id },
        data: { emailVerified: true },
      });
      const pet = await createPet(unverified, { name: 'Pip' });
      const conv = await startConversation(adopter, pet.id);
      await t.prisma.user.update({
        where: { id: unverified.id },
        data: { emailVerified: false },
      });
      await send(adopter, 'Hello?', conv);

      // Deleted sender: the thread is read-only, nobody to reply to.
      const leaver = await verifiedUser(t, { name: 'Lee Leaver' });
      const leaverConv = await startConversation(
        leaver,
        (await createPet(owner, { name: 'Rex' })).id,
      );
      await send(leaver, 'Bye soon', leaverConv);
      await t.prisma.user.update({
        where: { id: leaver.id },
        data: { deletedAt: new Date() },
      });

      expect(await sweepAfter(NOTIFY_DELAY_MS + MINUTE)).toEqual({
        emailsSent: 0,
      });
    });
  });
});
