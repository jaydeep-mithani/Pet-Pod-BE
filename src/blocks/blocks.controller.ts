import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { AuthenticatedRequestUser } from '../auth/types';
import { BlocksService } from './blocks.service';

@ApiTags('Blocks')
@ApiCookieAuth('pp_access')
@UseGuards(JwtAuthGuard)
@Controller('users')
export class BlocksController {
  constructor(private readonly blocks: BlocksService) {}

  @ApiOperation({ summary: 'People the current user has blocked.' })
  @Get('me/blocks')
  list(@CurrentUser() user: AuthenticatedRequestUser) {
    return this.blocks.list(user.id);
  }

  @ApiOperation({
    summary:
      'Block a person: no new conversations or messages either way. Idempotent.',
  })
  @Post(':id/block')
  @HttpCode(HttpStatus.OK)
  block(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedRequestUser,
  ) {
    return this.blocks.block(user.id, id);
  }

  @ApiOperation({ summary: 'Unblock a person. Idempotent.' })
  @Delete(':id/block')
  unblock(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedRequestUser,
  ) {
    return this.blocks.unblock(user.id, id);
  }
}
