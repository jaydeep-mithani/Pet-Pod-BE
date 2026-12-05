import { PetSize, PetSpecies } from '@prisma/client';
import { Transform, Type, type TransformFnParams } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  USER_FACING_PET_STATUSES,
  type UserFacingPetStatus,
} from '../pet-status';

const trim = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class ListPetsQuery {
  @IsOptional()
  @IsEnum(PetSpecies)
  species?: PetSpecies;

  @IsOptional()
  @IsEnum(PetSize)
  size?: PetSize;

  // Public browse filter: REMOVED listings are tombstones of deleted
  // accounts and must never be listable.
  @IsOptional()
  @IsIn(USER_FACING_PET_STATUSES)
  status?: UserFacingPetStatus;

  // Partial, case-insensitive match. Blank after trimming means "any city".
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  city?: string;

  @IsOptional()
  @IsString()
  ownerId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  // Opaque: pass back the `nextCursor` from the previous page.
  @IsOptional()
  @IsString()
  @MaxLength(200)
  cursor?: string;
}
