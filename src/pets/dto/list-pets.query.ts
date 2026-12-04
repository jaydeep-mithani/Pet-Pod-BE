import { PetSpecies } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import {
  USER_FACING_PET_STATUSES,
  type UserFacingPetStatus,
} from '../pet-status';

export class ListPetsQuery {
  @IsOptional()
  @IsEnum(PetSpecies)
  species?: PetSpecies;

  // Public browse filter: REMOVED listings are tombstones of deleted
  // accounts and must never be listable.
  @IsOptional()
  @IsIn(USER_FACING_PET_STATUSES)
  status?: UserFacingPetStatus;

  @IsOptional()
  @IsString()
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
}
