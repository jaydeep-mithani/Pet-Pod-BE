import request from 'supertest';
import { createTestApp, resetDatabase, type TestApp } from '../utils/test-app';
import { PET, createPet, verifiedUser, type Session } from '../utils/users';

describe('Pets', () => {
  let t: TestApp;
  let owner: Session;
  let stranger: Session;

  beforeAll(async () => {
    t = await createTestApp();
    await resetDatabase(t.prisma);
    owner = await verifiedUser(t, { name: 'Owner' });
    stranger = await verifiedUser(t, { name: 'Stranger' });
  });
  afterAll(() => t.close());

  const browse = (query: Record<string, string> = {}) =>
    request(t.http)
      .get('/pets')
      .query({ ownerId: owner.id, ...query });

  describe('POST /pets', () => {
    it('creates a listing that starts AVAILABLE, with ordered photos', async () => {
      const pet = await createPet(owner, {
        photos: [
          { url: 'https://res.cloudinary.com/test/a.jpg', publicId: 'a' },
          { url: 'https://res.cloudinary.com/test/b.jpg', publicId: 'b' },
        ],
      });
      expect(pet).toMatchObject({ ...PET, status: 'AVAILABLE' });

      const detail = await request(t.http).get(`/pets/${pet.id}`).expect(200);
      const photos = detail.body.photos as { url: string }[];
      expect(photos.map((p) => p.url)).toEqual([
        'https://res.cloudinary.com/test/a.jpg',
        'https://res.cloudinary.com/test/b.jpg',
      ]);
    });

    it('requires a session', async () => {
      await request(t.http).post('/pets').send(PET).expect(401);
    });

    it.each([
      ['an unknown species', { species: 'DRAGON' }],
      ['a negative age', { ageMonths: -1 }],
      ['a too-short description', { shortDescription: 'Too short' }],
      ['a 3-letter country', { country: 'USA' }],
      [
        'a photo without a URL protocol',
        { photos: [{ url: 'example.com/a.jpg' }] },
      ],
    ])('rejects %s with 400', async (_label, override) => {
      await owner.agent
        .post('/pets')
        .send({ ...PET, ...override })
        .expect(400);
    });
  });

  describe('GET /pets', () => {
    beforeAll(async () => {
      await t.prisma.pet.deleteMany({ where: { ownerId: owner.id } });
      await createPet(owner, { name: 'Dog in Austin' });
      await createPet(owner, { name: 'Cat in Austin', species: 'CAT' });
      await createPet(owner, { name: 'Dog in Denver', city: 'Denver' });
      const adopted = await createPet(owner, { name: 'Adopted dog' });
      await owner.agent
        .patch(`/pets/${adopted.id}`)
        .send({ status: 'ADOPTED' })
        .expect(200);
    });

    const names = (res: request.Response) =>
      (res.body as { name: string }[]).map((p) => p.name).sort();

    it('lists AVAILABLE pets by default', async () => {
      const res = await browse().expect(200);
      expect(names(res)).toEqual([
        'Cat in Austin',
        'Dog in Austin',
        'Dog in Denver',
      ]);
    });

    it('filters by species, city (case-insensitive) and status', async () => {
      expect(names(await browse({ species: 'CAT' }).expect(200))).toEqual([
        'Cat in Austin',
      ]);
      expect(names(await browse({ city: 'aUsT' }).expect(200))).toEqual([
        'Cat in Austin',
        'Dog in Austin',
      ]);
      expect(names(await browse({ status: 'ADOPTED' }).expect(200))).toEqual([
        'Adopted dog',
      ]);
    });

    it('never lets clients list REMOVED listings', async () => {
      await browse({ status: 'REMOVED' }).expect(400);
    });

    it('caps the page size', async () => {
      await browse({ limit: '51' }).expect(400);
      const res = await browse({ limit: '1' }).expect(200);
      expect(res.body).toHaveLength(1);
    });
  });

  describe('updating and deleting', () => {
    it('only lets the owner edit or delete', async () => {
      const pet = await createPet(owner);
      await stranger.agent
        .patch(`/pets/${pet.id}`)
        .send({ name: 'Hijacked' })
        .expect(403);
      await stranger.agent.delete(`/pets/${pet.id}`).expect(403);

      const res = await owner.agent
        .patch(`/pets/${pet.id}`)
        .send({ name: 'Renamed', status: 'PENDING' })
        .expect(200);
      expect(res.body).toMatchObject({ name: 'Renamed', status: 'PENDING' });

      await owner.agent.delete(`/pets/${pet.id}`).expect(204);
      await request(t.http).get(`/pets/${pet.id}`).expect(404);
    });

    it('does not let the owner set the system-only REMOVED status', async () => {
      const pet = await createPet(owner);
      await owner.agent
        .patch(`/pets/${pet.id}`)
        .send({ status: 'REMOVED' })
        .expect(400);
    });

    it('hides REMOVED listings from detail and the owner’s browse results', async () => {
      const pet = await createPet(owner, { name: 'Taken down' });
      await t.prisma.pet.update({
        where: { id: pet.id },
        data: { status: 'REMOVED' },
      });
      await request(t.http).get(`/pets/${pet.id}`).expect(404);
      const res = await browse().expect(200);
      expect((res.body as { id: string }[]).map((p) => p.id)).not.toContain(
        pet.id,
      );
    });

    it('GET /pets/mine lists all of the owner’s listings', async () => {
      const res = await owner.agent.get('/pets/mine').expect(200);
      const statuses = new Set(
        (res.body as { status: string }[]).map((p) => p.status),
      );
      expect(statuses).toContain('AVAILABLE');
      expect(statuses).toContain('ADOPTED');
      await request(t.http).get('/pets/mine').expect(401);
    });
  });

  describe('POST /uploads/signature', () => {
    it('signs uploads into the user’s own folder', async () => {
      const res = await owner.agent.post('/uploads/signature').expect(200);
      expect(res.body.folder).toBe(`pet-pod/${owner.id}`);
      await request(t.http).post('/uploads/signature').expect(401);
    });
  });
});
