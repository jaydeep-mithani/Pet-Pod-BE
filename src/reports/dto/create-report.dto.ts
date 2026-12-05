import { ReportReason } from '@prisma/client';
import { Transform, type TransformFnParams } from 'class-transformer';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

const trim = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim() || undefined : value;

/** Report a listing (petId) or a person (userId). */
export class CreateReportDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  petId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  userId?: string;

  /** The chat the report was made from, if any. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  conversationId?: string;

  @IsEnum(ReportReason)
  reason!: ReportReason;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  details?: string;
}
