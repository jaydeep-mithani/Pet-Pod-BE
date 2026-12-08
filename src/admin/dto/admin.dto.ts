import { ReportStatus } from '@prisma/client';
import { Transform, type TransformFnParams } from 'class-transformer';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

const trim = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim() || undefined : value;

export class ListReportsQuery {
  @IsOptional()
  @IsEnum(ReportStatus)
  status?: ReportStatus;
}

/** Optional note recorded on the reports an action resolves. */
export class AdminActionDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}
