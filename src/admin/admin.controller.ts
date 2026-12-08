import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AdminGuard } from '../auth/guards/admin.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { AuthenticatedRequestUser } from '../auth/types';
import { AdminService } from './admin.service';
import { AdminActionDto, ListReportsQuery } from './dto/admin.dto';

@ApiTags('Admin')
@ApiCookieAuth('pp_access')
@UseGuards(JwtAuthGuard, AdminGuard)
@Controller('admin')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @ApiOperation({ summary: 'Reports by status (default OPEN).' })
  @Get('reports')
  listReports(@Query() query: ListReportsQuery) {
    return this.admin.listReports(query.status);
  }

  @ApiOperation({ summary: 'Close a report without taking action.' })
  @Post('reports/:id/dismiss')
  @HttpCode(HttpStatus.OK)
  dismiss(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedRequestUser,
    @Body() dto: AdminActionDto,
  ) {
    return this.admin.dismissReport(id, user.id, dto.note);
  }

  @ApiOperation({
    summary: 'Take a listing down and resolve its open reports.',
  })
  @Post('pets/:id/takedown')
  @HttpCode(HttpStatus.OK)
  takeDownPet(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedRequestUser,
    @Body() dto: AdminActionDto,
  ) {
    return this.admin.takeDownPet(id, user.id, dto.note);
  }

  @ApiOperation({
    summary:
      'Suspend an account: signs it out everywhere, takes its listings down and resolves open reports about it.',
  })
  @Post('users/:id/suspend')
  @HttpCode(HttpStatus.OK)
  suspend(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedRequestUser,
    @Body() dto: AdminActionDto,
  ) {
    return this.admin.suspendUser(id, user.id, dto.note);
  }
}
