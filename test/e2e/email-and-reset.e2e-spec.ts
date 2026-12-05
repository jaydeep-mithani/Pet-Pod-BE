import request from 'supertest';
import { createTestApp, resetDatabase, type TestApp } from '../utils/test-app';
import {
  OTHER_PASSWORD,
  PET,
  latestVerificationCode,
  login,
  signup,
  uniqueEmail,
} from '../utils/users';

describe('Email verification and password reset', () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await createTestApp();
    await resetDatabase(t.prisma);
  });
  afterAll(() => t.close());

  describe('/auth/verify', () => {
    it('emails a 6-digit code that verifies the account', async () => {
      const s = await signup(t);
      await s.agent.post('/auth/verify/send').expect(200);
      const code = await latestVerificationCode(t, s.email);

      await s.agent
        .post('/auth/verify/check')
        .send({ code: code === '000000' ? '111111' : '000000' })
        .expect(400);
      await s.agent.post('/auth/verify/check').send({ code }).expect(200);

      const me = await s.agent.get('/users/me').expect(200);
      expect(me.body.emailVerified).toBe(true);
      // Nothing left to verify.
      await s.agent.post('/auth/verify/send').expect(409);
    });

    it('only accepts the newest code', async () => {
      const s = await signup(t);
      await s.agent.post('/auth/verify/send').expect(200);
      const first = await latestVerificationCode(t, s.email);
      const countBefore = t.emails.to(s.email).length;
      await s.agent.post('/auth/verify/send').expect(200);
      await t.emails.waitFor(
        s.email,
        () => t.emails.to(s.email).length > countBefore,
      );
      const second = await latestVerificationCode(t, s.email);

      if (first !== second) {
        await s.agent
          .post('/auth/verify/check')
          .send({ code: first })
          .expect(400);
      }
      await s.agent
        .post('/auth/verify/check')
        .send({ code: second })
        .expect(200);
    });

    it('rejects malformed codes', async () => {
      const s = await signup(t);
      await s.agent
        .post('/auth/verify/check')
        .send({ code: '12ab56' })
        .expect(400);
      await s.agent
        .post('/auth/verify/check')
        .send({ code: '12345' })
        .expect(400);
    });

    it('lets an unverified user fix their email and re-sends the code there', async () => {
      const s = await signup(t);
      const newEmail = uniqueEmail('fixed');
      const res = await s.agent
        .post('/auth/verify/change-email')
        .send({ email: newEmail })
        .expect(200);
      expect(res.body).toEqual({ changed: true, email: newEmail });

      const code = await latestVerificationCode(t, newEmail);
      await s.agent.post('/auth/verify/check').send({ code }).expect(200);
    });

    it('blocks listing a pet until the email is verified', async () => {
      const s = await signup(t);
      await s.agent.post('/pets').send(PET).expect(403);
    });
  });

  describe('/auth/password/forgot + /auth/password/reset', () => {
    it('answers the same way for unknown emails and sends nothing', async () => {
      const email = uniqueEmail('ghost');
      const res = await request(t.http)
        .post('/auth/password/forgot')
        .send({ email })
        .expect(200);
      expect(res.body).toEqual({ ok: true });
      await new Promise((r) => setTimeout(r, 200));
      expect(t.emails.to(email)).toHaveLength(0);
    });

    it('resets the password from the emailed link and signs out every device', async () => {
      const s = await signup(t);
      const otherDevice = await login(t, s);

      await request(t.http)
        .post('/auth/password/forgot')
        .send({ email: s.email })
        .expect(200);
      const mail = await t.emails.waitFor(s.email, (e) =>
        e.html.includes('/reset-password?token='),
      );
      const token = decodeURIComponent(
        /reset-password\?token=([^"&<\s]+)/.exec(mail.html)![1],
      );

      await request(t.http)
        .post('/auth/password/reset')
        .send({ token, password: OTHER_PASSWORD })
        .expect(200);

      // Old sessions and the old password are dead.
      await otherDevice.post('/auth/refresh').expect(401);
      await request(t.http)
        .post('/auth/login')
        .send({ email: s.email, password: s.password })
        .expect(401);

      // Logging straight back in works, even within the same second as the
      // reset (regression: passwordChangedAt wasn't floored to the second,
      // so the fresh access token was rejected).
      const fresh = request.agent(t.http);
      await fresh
        .post('/auth/login')
        .send({ email: s.email, password: OTHER_PASSWORD })
        .expect(200);
      const me = await fresh.get('/users/me').expect(200);
      // Following the emailed link also proves ownership of the address.
      expect(me.body.emailVerified).toBe(true);

      // The link is single-use.
      await request(t.http)
        .post('/auth/password/reset')
        .send({ token, password: 'Third-Password-9!' })
        .expect(400);
    });

    it('rejects an unknown token and a weak password', async () => {
      await request(t.http)
        .post('/auth/password/reset')
        .send({ token: 'a'.repeat(64), password: OTHER_PASSWORD })
        .expect(400);
      await request(t.http)
        .post('/auth/password/reset')
        .send({ token: 'a'.repeat(64), password: 'weakweakweak' })
        .expect(400);
    });
  });
});
