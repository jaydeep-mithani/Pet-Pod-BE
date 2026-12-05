import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export interface BlockState {
  /** The viewer blocked the other person. */
  blockedByMe: boolean;
  /** The other person blocked the viewer. */
  blockedMe: boolean;
}

/**
 * Person-to-person blocks. A block in either direction stops new
 * conversations and messages between the two (ConversationsService) and
 * message emails (MessageNotificationsService). Existing threads stay
 * readable for both sides.
 */
@Injectable()
export class BlocksService {
  constructor(private readonly prisma: PrismaService) {}

  async block(blockerId: string, blockedId: string) {
    if (blockerId === blockedId) {
      throw new BadRequestException("You can't block yourself");
    }
    const target = await this.prisma.user.findUnique({
      where: { id: blockedId },
      select: { deletedAt: true },
    });
    if (!target || target.deletedAt) {
      throw new NotFoundException('User not found');
    }
    await this.prisma.block.createMany({
      data: [{ blockerId, blockedId }],
      skipDuplicates: true,
    });
    return { blocked: true };
  }

  async unblock(blockerId: string, blockedId: string) {
    await this.prisma.block.deleteMany({ where: { blockerId, blockedId } });
    return { blocked: false };
  }

  list(blockerId: string) {
    return this.prisma.block.findMany({
      where: { blockerId },
      orderBy: { createdAt: 'desc' },
      select: {
        createdAt: true,
        blocked: { select: { id: true, name: true, avatarUrl: true } },
      },
    });
  }

  async state(viewerId: string, otherId: string): Promise<BlockState> {
    const rows = await this.prisma.block.findMany({
      where: {
        OR: [
          { blockerId: viewerId, blockedId: otherId },
          { blockerId: otherId, blockedId: viewerId },
        ],
      },
      select: { blockerId: true },
    });
    return {
      blockedByMe: rows.some((r) => r.blockerId === viewerId),
      blockedMe: rows.some((r) => r.blockerId === otherId),
    };
  }

  async blockedEitherWay(a: string, b: string): Promise<boolean> {
    const { blockedByMe, blockedMe } = await this.state(a, b);
    return blockedByMe || blockedMe;
  }
}
