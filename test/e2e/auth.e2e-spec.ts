import request from 'supertest';
import { cookieValue, setCookieFor } from '../utils/cookies';
import { createTestApp, resetDatabase, type TestApp } from '../utils/test-app';
import { PASSWORD, login, signup, uniqueEmail } from '../utils/users';

describe('Auth: signup, login, refresh, logout', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
    await resetDatabase(t.prisma);
  });
  afterAll(() => t.close());

  it('GET /healthz responds without auth', async () => {
    await request(t.http).get('/healthz').expect(200);
  });

  describe('POST /auth/signup', () => {
    it('creates the account and sets HTTP-only auth cookies', async () => {
      const email = uniqueEmail('signup');
      const res = await request(t.http)
        .post('/auth/signup')
        .send({ email, password: PASSWORD, name: '  Alex  ' })
        .expect(201);

      expect(res.body).toEqual({
        user: { id: expect.any(String), email, name: 'Alex' },
      });
      const access = setCookieFor(res, 'pp_access');
      const refresh = setCookieFor(res, 'pp_refresh');
      expect(access).toMatch(/HttpOnly/i);
      expect(refresh).toMatch(/HttpOnly/i);
      // The refresh cookie is only ever sent to /auth/* endpoints.
      expect(refresh).toMatch(/Path=\/auth/);
    });

    it('stores the email lower-cased and rejects duplicates case-insensitively', async () => {
      const email = uniqueEmail('dupe');
      await request(t.http)
        .post('/auth/signup')
        .send({ email: email.toUpperCase(), password: PASSWORD, name: 'Dupe' })
        .expect(201);
      const res = await request(t.http)
        .post('/auth/signup')
        .send({ email, password: PASSWORD, name: 'Dupe again' })
        .expect(409);
      expect(res.body.message).toBe('Email is already in use');
    });

    it.each([
      ['a weak password', { password: 'password' }],
      ['an invalid email', { email: 'not-an-email' }],
      ['a too-short name', { name: 'A' }],
      ['an unknown field', { isAdmin: true }],
    ])('rejects %s with 400', async (_label, override) => {
      await request(t.http)
        .post('/auth/signup')
        .send({
          email: uniqueEmail('invalid'),
          password: PASSWORD,
          name: 'Valid Name',
          ...override,
        })
        .expect(400);
    });
  });

  describe('POST /auth/login', () => {
    it('signs in with the right password', async () => {
      const s = await signup(t);
      const res = await request(t.http)
        .post('/auth/login')
        .send({ email: s.email.toUpperCase(), password: s.password })
        .expect(200);
      expect(res.body.user).toMatchObject({ id: s.id, email: s.email });
      expect(cookieValue(res, 'pp_access')).toBeTruthy();
    });

    it('handles simultaneous logins to one account (unique token per issue)', async () => {
      // Regression: tokens issued within the same second used to be
      // identical, so the refresh-token unique index threw a 500.
      const s = await signup(t);
      const results = await Promise.all(
        Array.from({ length: 4 }, () =>
          request(t.http)
            .post('/auth/login')
            .send({ email: s.email, password: s.password }),
        ),
      );
      expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200]);
      const refreshTokens = results.map((r) => cookieValue(r, 'pp_refresh'));
      expect(new Set(refreshTokens).size).toBe(4);
    });

    it('gives the same generic 401 for a wrong password and an unknown email', async () => {
      const s = await signup(t);
      const wrongPw = await request(t.http)
        .post('/auth/login')
        .send({ email: s.email, password: 'Wrong-Password-1!' })
        .expect(401);
      const unknown = await request(t.http)
        .post('/auth/login')
        .send({ email: uniqueEmail('nobody'), password: PASSWORD })
        .expect(401);
      expect(wrongPw.body.message).toBe(unknown.body.message);
    });
  });

  describe('GET /users/me', () => {
    it('requires a session', async () => {
      await request(t.http).get('/users/me').expect(401);
    });

    it('returns the profile with credential flags and never the hash', async () => {
      const s = await signup(t, { name: 'Profile Person' });
      const res = await s.agent.get('/users/me').expect(200);
      expect(res.body).toMatchObject({
        id: s.id,
        email: s.email,
        name: 'Profile Person',
        emailVerified: false,
        hasPassword: true,
        googleLinked: false,
      });
      expect(res.body).not.toHaveProperty('passwordHash');
      expect(res.body).not.toHaveProperty('googleId');
    });
  });

  describe('POST /auth/refresh', () => {
    it('rotates the refresh token and rejects reuse of the old one', async () => {
      const email = uniqueEmail('rotate');
      const signupRes = await request(t.http)
        .post('/auth/signup')
        .send({ email, password: PASSWORD, name: 'Rotator' })
        .expect(201);
      const firstRefresh = cookieValue(signupRes, 'pp_refresh')!;

      const rotated = await request(t.http)
        .post('/auth/refresh')
        .set('Cookie', `pp_refresh=${firstRefresh}`)
        .expect(200);
      const secondRefresh = cookieValue(rotated, 'pp_refresh')!;
      expect(secondRefresh).toBeTruthy();
      expect(secondRefresh).not.toBe(firstRefresh);

      // Replaying the already-rotated token fails...
      await request(t.http)
        .post('/auth/refresh')
        .set('Cookie', `pp_refresh=${firstRefresh}`)
        .expect(401);
      // ...while the new one keeps working.
      await request(t.http)
        .post('/auth/refresh')
        .set('Cookie', `pp_refresh=${secondRefresh}`)
        .expect(200);
    });

    it('rejects a missing or garbage refresh cookie', async () => {
      await request(t.http).post('/auth/refresh').expect(401);
      await request(t.http)
        .post('/auth/refresh')
        .set('Cookie', 'pp_refresh=not-a-jwt')
        .expect(401);
    });
  });

  describe('POST /auth/logout', () => {
    it('revokes this device’s refresh token and leaves other devices alone', async () => {
      const s = await signup(t);
      const otherDevice = await login(t, s);

      const loginRes = await request(t.http)
        .post('/auth/login')
        .send({ email: s.email, password: s.password })
        .expect(200);
      const access = cookieValue(loginRes, 'pp_access')!;
      const refresh = cookieValue(loginRes, 'pp_refresh')!;

      const out = await request(t.http)
        .post('/auth/logout')
        .set('Cookie', [`pp_access=${access}`, `pp_refresh=${refresh}`])
        .expect(200);
      // Cookies are cleared client-side...
      expect(setCookieFor(out, 'pp_refresh')).toMatch(
        /Expires=Thu, 01 Jan 1970/,
      );
      // ...and the token is revoked server-side, so replaying it fails.
      await request(t.http)
        .post('/auth/refresh')
        .set('Cookie', `pp_refresh=${refresh}`)
        .expect(401);

      await otherDevice.get('/users/me').expect(200);
      await otherDevice.post('/auth/refresh').expect(200);
    });
  });
});
