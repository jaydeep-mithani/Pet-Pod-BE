import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, ReportStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

const PERSON = {
  id: true,
  name: true,
  email: true,
  avatarUrl: true,
  deletedAt: true,
  suspendedAt: true,
} satisfies Prisma.UserSelect;

const REPORT_ADMIN_SELECT = {
  id: true,
  reason: true,
  details: true,
  status: true,
  createdAt: true,
  resolvedAt: true,
  resolutionNote: true,
  conversationId: true,
  reporter: { select: PERSON },
  reportedUser: { select: PERSON },
  resolvedBy: { select: { id: true, name: true } },
  pet: {
    select: {
      id: true,
      name: true,
      species: true,
      status: true,
      photos: {
        select: { url: true },
        orderBy: { order: 'asc' },
        take: 1,
      },
    },
  },
} satisfies Prisma.ReportSelect;

/** Shown per status; the queue is small enough not to need paging yet. */
const LIST_LIMIT = 100;

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  listReports(status: ReportStatus = 'OPEN') {
    return this.prisma.report.findMany({
      where: { status },
      // The open queue reads oldest first; history newest first.
      orderBy: { createdAt: status === 'OPEN' ? 'asc' : 'desc' },
      take: LIST_LIMIT,
      select: REPORT_ADMIN_SELECT,
    });
  }

  async dismissReport(reportId: string, adminId: string, note?: string) {
    const { count } = await this.prisma.report.updateMany({
      where: { id: reportId, status: 'OPEN' },
      data: this.resolution('DISMISSED', adminId, note),
    });
    if (count === 0) {
      const exists = await this.prisma.report.count({
        where: { id: reportId },
      });
      if (!exists) throw new NotFoundException('Report not found');
      throw new ConflictException('This report was already resolved');
    }
    return this.prisma.report.findUniqueOrThrow({
      where: { id: reportId },
      select: REPORT_ADMIN_SELECT,
    });
  }

  /**
   * Take a listing down (status REMOVED: hidden everywhere, no new chats,
   * existing ones stay readable) and resolve its open reports.
   */
  async takeDownPet(petId: string, adminId: string, note?: string) {
    const pet = await this.prisma.pet.findUnique({
      where: { id: petId },
      select: { id: true },
    });
    if (!pet) throw new NotFoundException('Pet not found');
    const [, resolved] = await this.prisma.$transaction([
      this.prisma.pet.update({
        where: { id: petId },
        data: { status: 'REMOVED' },
      }),
      this.prisma.report.updateMany({
        where: { petId, status: 'OPEN' },
        data: this.resolution('ACTIONED', adminId, note),
      }),
    ]);
    return {
      petId,
      status: 'REMOVED' as const,
      resolvedReports: resolved.count,
    };
  }

  /**
   * Suspend an account: it can't sign in or use existing sessions, its
   * listings are taken down, and open reports about it are resolved.
   * Conversations stay readable for the other side.
   */
  async suspendUser(userId: string, adminId: string, note?: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, deletedAt: true, suspendedAt: true },
    });
    if (!user || user.deletedAt) throw new NotFoundException('User not found');
    if (user.role === 'ADMIN') {
      throw new BadRequestException("Admins can't be suspended");
    }
    const now = new Date();
    const [, , removed, resolved] = await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { suspendedAt: user.suspendedAt ?? now },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      }),
      this.prisma.pet.updateMany({
        where: { ownerId: userId, status: { not: 'REMOVED' } },
        data: { status: 'REMOVED' },
      }),
      this.prisma.report.updateMany({
        where: { reportedUserId: userId, status: 'OPEN' },
        data: this.resolution('ACTIONED', adminId, note),
      }),
    ]);
    return {
      userId,
      suspendedAt: (user.suspendedAt ?? now).toISOString(),
      removedListings: removed.count,
      resolvedReports: resolved.count,
    };
  }

  private resolution(
    status: Exclude<ReportStatus, 'OPEN'>,
    adminId: string,
    note?: string,
  ) {
    return {
      status,
      resolvedAt: new Date(),
      resolvedById: adminId,
      resolutionNote: note ?? null,
    };
  }
}
