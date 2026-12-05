import { BadRequestException } from '@nestjs/common';

/**
 * Keyset cursor for the public pet listing, ordered newest first.
 *
 * It encodes the (createdAt, id) of the last pet on a page instead of an
 * offset, so pages stay stable while pets are listed or adopted in between
 * requests, and it still works if that last pet has since left the results.
 * The id breaks ties between pets created in the same millisecond.
 */
export interface PetCursor {
  createdAt: Date;
  id: string;
}

const SEPARATOR = '|';
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export function encodePetCursor({ createdAt, id }: PetCursor): string {
  return Buffer.from(
    `${createdAt.toISOString()}${SEPARATOR}${id}`,
    'utf8',
  ).toString('base64url');
}

export function decodePetCursor(cursor: string): PetCursor {
  const raw = Buffer.from(cursor, 'base64url').toString('utf8');
  const [iso, id, ...rest] = raw.split(SEPARATOR);
  const createdAt = new Date(iso);
  if (
    rest.length > 0 ||
    !id ||
    !ID_PATTERN.test(id) ||
    Number.isNaN(createdAt.getTime()) ||
    createdAt.toISOString() !== iso
  ) {
    throw new BadRequestException('Invalid cursor');
  }
  return { createdAt, id };
}
