import { PetStatus } from '@prisma/client';

// REMOVED is system-only (set by account deletion): clients can neither set
// it nor filter by it. Validate client input against this list with IsIn,
// never IsEnum(PetStatus).
export const USER_FACING_PET_STATUSES = [
  PetStatus.AVAILABLE,
  PetStatus.PENDING,
  PetStatus.ADOPTED,
] as const;

export type UserFacingPetStatus = (typeof USER_FACING_PET_STATUSES)[number];
