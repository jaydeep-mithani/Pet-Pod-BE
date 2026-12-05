import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthenticatedRequestUser } from '../types';

/**
 * Admin-only endpoints. Use AFTER JwtAuthGuard. Reads the role from the
 * database on every request, so revoking ADMIN takes effect immediately.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthenticatedRequestUser }>();
    const record = req.user
      ? await this.prisma.user.findUnique({
          where: { id: req.user.id },
          select: { role: true },
        })
      : null;
    if (record?.role !== 'ADMIN') {
      throw new ForbiddenException('Admins only');
    }
    return true;
  }
}
