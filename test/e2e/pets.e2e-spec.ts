import request from 'supertest';
import { createTestApp, resetDatabase, type TestApp } from '../utils/test-app';
import { PET, createPet, verifiedUser, type Session } from '../utils/users';

type Page = { items: { name: string }[]; nextCursor: string | null };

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
      await createPet(owner, {
        name: 'Cat in Austin',
        species: 'CAT',
        size: 'SMALL',
      });
      await createPet(owner, {
        name: 'Dog in Denver',
        city: 'Denver',
        size: 'LARGE',
      });
      const adopted = await createPet(owner, { name: 'Adopted dog' });
      await owner.agent
        .patch(`/pets/${adopted.id}`)
        .send({ status: 'ADOPTED' })
        .expect(200);
    });

    const names = (res: request.Response) =>
      (res.body as Page).items.map((p) => p.name).sort();

    it('lists AVAILABLE pets by default', async () => {
      const res = await browse().expect(200);
      expect(names(res)).toEqual([
        'Cat in Austin',
        'Dog in Austin',
        'Dog in Denver',
      ]);
    });

    it('filters by species, size, city (case-insensitive) and status', async () => {
      expect(names(await browse({ species: 'CAT' }).expect(200))).toEqual([
        'Cat in Austin',
      ]);
      expect(names(await browse({ size: 'LARGE' }).expect(200))).toEqual([
        'Dog in Denver',
      ]);
      expect(names(await browse({ city: ' aUsT ' }).expect(200))).toEqual([
        'Cat in Austin',
        'Dog in Austin',
      ]);
      expect(
        names(await browse({ species: 'DOG', city: 'austin' }).expect(200)),
      ).toEqual(['Dog in Austin']);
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
      expect((res.body as Page).items).toHaveLength(1);
    });

    it('returns no cursor on the last page', async () => {
      const res = await browse({ limit: '3' }).expect(200);
      expect(res.body).toMatchObject({ nextCursor: null });
      expect((res.body as Page).items).toHaveLength(3);
    });

    it('rejects a malformed cursor', async () => {
      await browse({ cursor: 'not-a-cursor' }).expect(400);
    });
  });

  describe('GET /pets pagination', () => {
    let pager: Session;

    beforeAll(async () => {
      pager = await verifiedUser(t, { name: 'Pager' });
      const names = ['A', 'B', 'C', 'D', 'E'];
      for (const [i, name] of names.entries()) {
        const pet = await createPet(pager, {
          name,
          species: name === 'C' ? 'CAT' : 'DOG',
        });
        // A minute apart, so "newest first" doesn't hinge on insert timing.
        await t.prisma.pet.update({
          where: { id: pet.id },
          data: { createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)) },
        });
      }
    });

    /** Follows nextCursor until the end and returns each page's names. */
    async function walk(query: Record<string, string>) {
      const pages: string[][] = [];
      let cursor: string | null = null;
      do {
        const res = await request(t.http)
          .get('/pets')
          .query({ ownerId: pager.id, ...query, ...(cursor ? { cursor } : {}) })
          .expect(200);
        const page = res.body as Page;
        pages.push(page.items.map((p) => p.name));
        cursor = page.nextCursor;
      } while (cursor && pages.length < 10);
      return pages;
    }

    it('pages newest first with no gaps or repeats', async () => {
      expect(await walk({ limit: '2' })).toEqual([
        ['E', 'D'],
        ['C', 'B'],
        ['A'],
      ]);
    });

    it('keeps filters applied on later pages', async () => {
      expect(await walk({ limit: '2', species: 'DOG' })).toEqual([
        ['E', 'D'],
        ['B', 'A'],
      ]);
    });

    it('breaks createdAt ties by id', async () => {
      await t.prisma.pet.updateMany({
        where: { ownerId: pager.id },
        data: { createdAt: new Date(Date.UTC(2026, 0, 2)) },
      });
      const pages = await walk({ limit: '2' });
      expect(pages.map((p) => p.length)).toEqual([2, 2, 1]);
      expect(pages.flat().sort()).toEqual(['A', 'B', 'C', 'D', 'E']);
    });

    it('still works after the last pet on a page is adopted', async () => {
      const first = (
        await request(t.http)
          .get('/pets')
          .query({ ownerId: pager.id, limit: '2' })
          .expect(200)
      ).body as Page;
      const lastOnPage = await t.prisma.pet.findFirstOrThrow({
        where: { ownerId: pager.id, name: first.items[1].name },
      });
      await t.prisma.pet.update({
        where: { id: lastOnPage.id },
        data: { status: 'ADOPTED' },
      });

      const next = (
        await request(t.http)
          .get('/pets')
          .query({ ownerId: pager.id, limit: '2', cursor: first.nextCursor })
          .expect(200)
      ).body as Page;
      expect(next.items).toHaveLength(2);
      expect(next.items.map((p) => p.name)).not.toContain(first.items[0].name);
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
      const { items } = res.body as { items: { id: string }[] };
      expect(items.map((p) => p.id)).not.toContain(pet.id);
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
