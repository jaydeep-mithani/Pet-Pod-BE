import { PartialType } from '@nestjs/mapped-types';
import { IsIn, IsOptional } from 'class-validator';
import { CreatePetDto } from './create-pet.dto';
import {
  USER_FACING_PET_STATUSES,
  type UserFacingPetStatus,
} from '../pet-status';

export class UpdatePetDto extends PartialType(CreatePetDto) {
  @IsOptional()
  @IsIn(USER_FACING_PET_STATUSES)
  status?: UserFacingPetStatus;
}
