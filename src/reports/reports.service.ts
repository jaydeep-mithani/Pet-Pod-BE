import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EmailService } from '../email/email.service';
import { newReportTemplate } from '../email/templates/new-report.template';
import { PrismaService } from '../prisma/prisma.service';
import { CreateReportDto } from './dto/create-report.dto';
import { REPORT_REASON_LABEL } from './report-reasons';

/**
 * Per reporter rather than per IP: the throttler runs before authentication
 * and every request reaches the API through the same proxy.
 */
export const REPORTS_PER_HOUR = 10;

const REPORT_SELECT = {
  id: true,
  reason: true,
  status: true,
  createdAt: true,
} as const;

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly config: ConfigService,
  ) {}

  async create(reporterId: string, dto: CreateReportDto) {
    const { petId, userId, conversationId, reason, details } = dto;
    if (!petId && !userId) {
      throw new BadRequestException('Choose a listing or a person to report');
    }

    let reportedUserId: string;
    let petName: string | null = null;
    if (petId) {
      const pet = await this.prisma.pet.findUnique({
        where: { id: petId },
        select: { ownerId: true, status: true, name: true },
      });
      if (!pet || pet.status === 'REMOVED') {
        throw new NotFoundException('Pet not found');
      }
      if (userId && userId !== pet.ownerId) {
        throw new BadRequestException("That person doesn't own this listing");
      }
      reportedUserId = pet.ownerId;
      petName = pet.name;
    } else {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { deletedAt: true },
      });
      if (!user || user.deletedAt)
        throw new NotFoundException('User not found');
      reportedUserId = userId!;
    }
    if (reportedUserId === reporterId) {
      throw new BadRequestException(
        petId
          ? "You can't report your own listing"
          : "You can't report yourself",
      );
    }

    if (conversationId) {
      const conv = await this.prisma.conversation.findUnique({
        where: { id: conversationId },
        select: { ownerId: true, adopterId: true },
      });
      const participants = conv ? [conv.ownerId, conv.adopterId] : [];
      if (
        !participants.includes(reporterId) ||
        !participants.includes(reportedUserId)
      ) {
        throw new ForbiddenException("You're not part of this conversation");
      }
    }

    // One open report per reporter and target: repeats return the first.
    const existing = await this.prisma.report.findFirst({
      where: {
        reporterId,
        reportedUserId,
        petId: petId ?? null,
        status: 'OPEN',
      },
      select: REPORT_SELECT,
    });
    if (existing) return existing;

    const recent = await this.prisma.report.count({
      where: {
        reporterId,
        createdAt: { gt: new Date(Date.now() - 60 * 60_000) },
      },
    });
    if (recent >= REPORTS_PER_HOUR) {
      throw new HttpException(
        "You've sent a lot of reports. Please try again in a little while.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const report = await this.prisma.report.create({
      data: {
        reporterId,
        reportedUserId,
        petId: petId ?? null,
        conversationId: conversationId ?? null,
        reason,
        details: details ?? null,
      },
      select: {
        ...REPORT_SELECT,
        reporter: { select: { name: true } },
        reportedUser: { select: { name: true } },
      },
    });

    // Best effort: a failed email mustn't fail the report.
    void this.notifyAdmins({
      reasonLabel: REPORT_REASON_LABEL[reason],
      targetLabel: petId
        ? `the listing “${petName ?? 'Unnamed pet'}” by ${report.reportedUser.name}`
        : report.reportedUser.name,
      reporterName: report.reporter.name,
      details: details ?? null,
    });

    const { reporter, reportedUser, ...rest } = report;
    void reporter;
    void reportedUser;
    return rest;
  }

  private async notifyAdmins(args: {
    reasonLabel: string;
    targetLabel: string;
    reporterName: string;
    details: string | null;
  }) {
    try {
      const admins = await this.prisma.user.findMany({
        where: { role: 'ADMIN', deletedAt: null, suspendedAt: null },
        select: { email: true },
      });
      if (admins.length === 0) {
        this.logger.warn('New report filed, but there are no admins to tell');
        return;
      }
      const base = (this.config.get<string>('APP_URL') ?? '').replace(
        /\/$/,
        '',
      );
      const { subject, html } = newReportTemplate({
        ...args,
        reviewUrl: `${base}/admin/reports`,
      });
      await Promise.all(
        admins.map((a) => this.email.send({ to: a.email, subject, html })),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Report notification failed: ${message}`);
    }
  }
}
