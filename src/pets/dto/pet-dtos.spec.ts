import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListPetsQuery } from './list-pets.query';
import { UpdatePetDto } from './update-pet.dto';

async function errorsFor<T extends object>(
  cls: new () => T,
  plain: Record<string, unknown>,
): Promise<string[]> {
  const errors = await validate(plainToInstance(cls, plain));
  return errors.map((e) => e.property);
}

describe('pet DTOs: system-only REMOVED status', () => {
  it.each(['AVAILABLE', 'PENDING', 'ADOPTED'])(
    'accepts %s in the browse filter and in updates',
    async (status) => {
      expect(await errorsFor(ListPetsQuery, { status })).toEqual([]);
      expect(await errorsFor(UpdatePetDto, { status })).toEqual([]);
    },
  );

  it('rejects REMOVED in the browse filter and in updates', async () => {
    expect(await errorsFor(ListPetsQuery, { status: 'REMOVED' })).toEqual([
      'status',
    ]);
    expect(await errorsFor(UpdatePetDto, { status: 'REMOVED' })).toEqual([
      'status',
    ]);
  });

  it('validates the size filter and trims the city', async () => {
    expect(await errorsFor(ListPetsQuery, { size: 'LARGE' })).toEqual([]);
    expect(await errorsFor(ListPetsQuery, { size: 'HUGE' })).toEqual(['size']);
    expect(plainToInstance(ListPetsQuery, { city: '  Austin ' }).city).toBe(
      'Austin',
    );
    expect(await errorsFor(ListPetsQuery, { city: 'x'.repeat(101) })).toEqual([
      'city',
    ]);
  });

  it('coerces and bounds the page size', async () => {
    expect(await errorsFor(ListPetsQuery, { limit: '24' })).toEqual([]);
    expect(await errorsFor(ListPetsQuery, { limit: '0' })).toEqual(['limit']);
    expect(await errorsFor(ListPetsQuery, { limit: '51' })).toEqual(['limit']);
  });
});
