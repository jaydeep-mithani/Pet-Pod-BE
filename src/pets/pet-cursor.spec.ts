import { BadRequestException } from '@nestjs/common';
import { decodePetCursor, encodePetCursor } from './pet-cursor';

describe('pet cursor', () => {
  const position = {
    createdAt: new Date('2026-03-04T05:06:07.089Z'),
    id: 'cmabc123xyz',
  };

  it('round-trips a page position, keeping millisecond precision', () => {
    const cursor = encodePetCursor(position);
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/); // safe in a query string
    expect(decodePetCursor(cursor)).toEqual(position);
  });

  const encode = (raw: string) =>
    Buffer.from(raw, 'utf8').toString('base64url');

  it.each([
    ['garbage', 'not-a-cursor'],
    ['an empty id', encode('2026-03-04T05:06:07.089Z|')],
    ['an unparseable date', encode('yesterday|cmabc123xyz')],
    ['a non-canonical date', encode('2026-03-04|cmabc123xyz')],
    ['an id with SQL in it', encode("2026-03-04T05:06:07.089Z|x' OR 1=1")],
    ['extra fields', encode('2026-03-04T05:06:07.089Z|a|b')],
  ])('rejects %s with a 400', (_label, cursor) => {
    expect(() => decodePetCursor(cursor)).toThrow(BadRequestException);
  });
});
