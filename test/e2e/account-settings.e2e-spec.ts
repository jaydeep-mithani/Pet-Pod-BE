import request from 'supertest';
import { createTestApp, resetDatabase, type TestApp } from '../utils/test-app';
import {
  OTHER_PASSWORD,
  PASSWORD,
  createPet,
  login,
  makeGoogleOnly,
  signup,
  verifiedUser,
} from '../utils/users';

/** JwtStrategy compares whole-second iat values; step past the current second. */
const nextSecond = () =>
  new Promise((r) => setTimeout(r, 1100 - (Date.now() % 1000)));

describe('Account settings: password, sessions, deletion', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
    await resetDatabase(t.prisma);
  });
  afterAll(() => t.close());

  describe('PATCH /auth/password', () => {
    it('validates the request', async () => {
      const s = await signup(t);
      // Wrong current password: 403 (not 401, which the FE treats as an
      // expired session and retries after a refresh).
      await s.agent
        .patch('/auth/password')
        .send({ currentPassword: 'Not-It-123!', newPassword: OTHER_PASSWORD })
        .expect(403);
      await s.agent
        .patch('/auth/password')
        .send({ newPassword: OTHER_PASSWORD })
        .expect(400); // current password required when one exists
      await s.agent
        .patch('/auth/password')
        .send({ currentPassword: PASSWORD, newPassword: 'aaaaaaaaaa' })
        .expect(400); // too weak
      await s.agent
        .patch('/auth/password')
        .send({ currentPassword: PASSWORD, newPassword: PASSWORD })
        .expect(400); // unchanged
      await request(t.http)
        .patch('/auth/password')
        .send({ currentPassword: PASSWORD, newPassword: OTHER_PASSWORD })
        .expect(401); // no session
    });

    it('keeps this device signed in and signs out every other one', async () => {
      const s = await signup(t);
      const otherDevice = await login(t, s);
      await nextSecond();

      await s.agent
        .patch('/auth/password')
        .send({ currentPassword: PASSWORD, newPassword: OTHER_PASSWORD })
        .expect(200);

      await s.agent.get('/users/me').expect(200);
      await s.agent.post('/auth/refresh').expect(200);

      // Both the other device's access token and its refresh token are dead.
      await otherDevice.get('/users/me').expect(401);
      await otherDevice.post('/auth/refresh').expect(401);

      await request(t.http)
        .post('/auth/login')
        .send({ email: s.email, password: PASSWORD })
        .expect(401);
      await request(t.http)
        .post('/auth/login')
        .send({ email: s.email, password: OTHER_PASSWORD })
        .expect(200);
    });

    it('lets a Google-only account set a first password without a current one', async () => {
      const s = await signup(t);
      await makeGoogleOnly(t, s);

      const before = await s.agent.get('/users/me').expect(200);
      expect(before.body).toMatchObject({
        hasPassword: false,
        googleLinked: true,
      });

      await s.agent
        .patch('/auth/password')
        .send({ newPassword: OTHER_PASSWORD })
        .expect(200);

      const after = await s.agent.get('/users/me').expect(200);
      expect(after.body).toMatchObject({
        hasPassword: true,
        googleLinked: true,
      });
      await request(t.http)
        .post('/auth/login')
        .send({ email: s.email, password: OTHER_PASSWORD })
        .expect(200);
    });
  });

  describe('POST /auth/logout-all', () => {
    it('revokes every other session and keeps this one', async () => {
      const s = await signup(t);
      const deviceB = await login(t, s);
      const deviceC = await login(t, s);

      const res = await s.agent.post('/auth/logout-all').expect(200);
      expect(res.body).toEqual({ revoked: 2 });

      await deviceB.post('/auth/refresh').expect(401);
      await deviceC.post('/auth/refresh').expect(401);
      await s.agent.post('/auth/refresh').expect(200);
    });

    it('reports zero when there are no other sessions', async () => {
      const s = await signup(t);
      const res = await s.agent.post('/auth/logout-all').expect(200);
      expect(res.body).toEqual({ revoked: 0 });
    });
  });

  describe('DELETE /users/me', () => {
    it('requires the correct password for password accounts', async () => {
      const s = await signup(t);
      await s.agent.delete('/users/me').send({}).expect(400);
      await s.agent
        .delete('/users/me')
        .send({ password: 'Wrong-Password-1!' })
        .expect(403);
      // A failed attempt changes nothing.
      await s.agent.get('/users/me').expect(200);
    });

    it('anonymizes the account, takes listings down, and frees the email', async () => {
      const s = await verifiedUser(t, { name: 'Leaving Soon' });
      const otherDevice = await login(t, s);
      const pet = await createPet(s);

      await s.agent
        .delete('/users/me')
        .send({ password: s.password })
        .expect(200);

      // Every session is dead.
      await s.agent.get('/users/me').expect(401);
      await otherDevice.post('/auth/refresh').expect(401);
      await request(t.http)
        .post('/auth/login')
        .send({ email: s.email, password: s.password })
        .expect(401);

      // The row is scrubbed but kept (conversations reference it).
      const row = await t.prisma.user.findUniqueOrThrow({
        where: { id: s.id },
      });
      expect(row).toMatchObject({
        name: 'Deleted user',
        email: `deleted+${s.id}@petpod.invalid`,
        passwordHash: null,
        googleId: null,
        avatarUrl: null,
        bio: null,
        city: null,
        emailVerified: false,
      });
      expect(row.deletedAt).toBeInstanceOf(Date);

      // The public profile shows the tombstone, not the old details.
      const profile = await request(t.http).get(`/users/${s.id}`).expect(200);
      expect(profile.body.name).toBe('Deleted user');

      // Listings flip to REMOVED and disappear from public view.
      const petRow = await t.prisma.pet.findUniqueOrThrow({
        where: { id: pet.id },
      });
      expect(petRow.status).toBe('REMOVED');
      await request(t.http).get(`/pets/${pet.id}`).expect(404);

      // The real address can sign up again as a brand-new account.
      const again = await signup(t, { email: s.email });
      expect(again.id).not.toBe(s.id);
    });

    it('deletes a Google-only account without a password', async () => {
      const s = await signup(t);
      await makeGoogleOnly(t, s);
      await s.agent.delete('/users/me').send({}).expect(200);
      await s.agent.get('/users/me').expect(401);
    });
  });
});
