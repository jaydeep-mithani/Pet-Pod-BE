import request from 'supertest';
import { AccountSuspendedException } from '../../src/auth/account-suspended.exception';
import { AuthService } from '../../src/auth/auth.service';
import { REPORTS_PER_HOUR } from '../../src/reports/reports.service';
import {
  MessageNotificationsService,
  NOTIFY_DELAY_MS,
} from '../../src/notifications/message-notifications.service';
import { createTestApp, resetDatabase, type TestApp } from '../utils/test-app';
import { createPet, verifiedUser, type Session } from '../utils/users';

interface Conversation {
  id: string;
  canMessage: boolean;
  blockedByMe: boolean;
}
interface ApiError {
  message: string;
  code?: string;
}
interface Report {
  id: string;
  status: string;
  reason: string;
}

describe('Trust & safety', () => {
  let t: TestApp;
  let owner: Session;
  let adopter: Session;
  let outsider: Session;
  let admin: Session;
  let petId: string;
  let conversationId: string;

  beforeAll(async () => {
    t = await createTestApp();
    await resetDatabase(t.prisma);
    owner = await verifiedUser(t, { name: 'Olive Owner' });
    adopter = await verifiedUser(t, { name: 'Ada Adopter' });
    outsider = await verifiedUser(t, { name: 'Otto Outsider' });
    admin = await verifiedUser(t, { name: 'Ari Admin' });
    await t.prisma.user.update({
      where: { id: admin.id },
      data: { role: 'ADMIN' },
    });
    petId = (await createPet(owner, { name: 'Biscuit' })).id;
    conversationId = await startConversation(adopter, petId);
  });
  afterAll(() => t.close());

  async function startConversation(s: Session, id: string) {
    const res = await s.agent
      .post('/conversations')
      .send({ petId: id })
      .expect(200);
    return (res.body as { id: string }).id;
  }

  const send = (s: Session, body: string, id = conversationId) =>
    s.agent.post(`/conversations/${id}/messages`).send({ body });

  const block = (s: Session, other: Session) =>
    s.agent.post(`/users/${other.id}/block`).expect(200);
  const unblock = (s: Session, other: Session) =>
    s.agent.delete(`/users/${other.id}/block`).expect(200);

  const getConversation = async (s: Session) =>
    (await s.agent.get(`/conversations/${conversationId}`).expect(200))
      .body as Conversation;

  describe('blocking', () => {
    it('blocks and unblocks idempotently and lists who you blocked', async () => {
      await block(adopter, outsider);
      const again = await block(adopter, outsider);
      expect(again.body).toEqual({ blocked: true });

      const list = await adopter.agent.get('/users/me/blocks').expect(200);
      expect(list.body).toEqual([
        expect.objectContaining({
          blocked: expect.objectContaining({
            id: outsider.id,
            name: 'Otto Outsider',
          }) as unknown,
        }),
      ]);

      await adopter.agent.post(`/users/${adopter.id}/block`).expect(400);
      await adopter.agent.post('/users/nobody/block').expect(404);

      expect((await unblock(adopter, outsider)).body).toEqual({
        blocked: false,
      });
      await unblock(adopter, outsider);
      const empty = await adopter.agent.get('/users/me/blocks').expect(200);
      expect(empty.body).toEqual([]);
    });

    it('stops messages both ways but keeps the thread readable', async () => {
      await send(adopter, 'Hello before the block').expect(201);
      await block(adopter, owner);

      const mine = await send(adopter, 'Still there?').expect(403);
      expect(mine.body as ApiError).toMatchObject({
        code: 'BLOCKED',
        message: 'You blocked this person. Unblock them to send messages.',
      });
      const theirs = await send(owner, 'Hi?').expect(403);
      expect(theirs.body as ApiError).toMatchObject({
        code: 'BLOCKED',
        message: "You can't reply to this conversation.",
      });

      expect(await getConversation(adopter)).toMatchObject({
        canMessage: false,
        blockedByMe: true,
      });
      expect(await getConversation(owner)).toMatchObject({
        canMessage: false,
        blockedByMe: false,
      });
      await owner.agent
        .get(`/conversations/${conversationId}/messages`)
        .expect(200);

      await unblock(adopter, owner);
      await send(owner, 'Welcome back').expect(201);
      expect(await getConversation(adopter)).toMatchObject({
        canMessage: true,
        blockedByMe: false,
      });
    });

    it('stops new conversations but still opens existing ones', async () => {
      await block(owner, outsider);
      await block(owner, adopter);

      const res = await outsider.agent
        .post('/conversations')
        .send({ petId })
        .expect(403);
      expect((res.body as ApiError).code).toBe('BLOCKED');
      expect(await startConversation(adopter, petId)).toBe(conversationId);

      await unblock(owner, outsider);
      await unblock(owner, adopter);
    });

    it('sends no message emails across a block', async () => {
      await t.prisma.message.deleteMany();
      t.emails.sent.length = 0;
      await send(adopter, 'Are you ignoring me?').expect(201);
      await block(owner, adopter);

      const sweep = t.app.get(MessageNotificationsService);
      expect(
        await sweep.sweep(new Date(Date.now() + NOTIFY_DELAY_MS + 60_000)),
      ).toEqual({ emailsSent: 0 });

      await unblock(owner, adopter);
    });
  });

  describe('reports', () => {
    it('reports a listing, emails admins, and folds repeats into one', async () => {
      const res = await adopter.agent
        .post('/reports')
        .send({ petId, reason: 'SCAM', details: '  Asked for a deposit.  ' })
        .expect(201);
      const report = res.body as Report;
      expect(report).toMatchObject({ reason: 'SCAM', status: 'OPEN' });

      const row = await t.prisma.report.findUniqueOrThrow({
        where: { id: report.id },
      });
      expect(row).toMatchObject({
        reporterId: adopter.id,
        reportedUserId: owner.id,
        petId,
        details: 'Asked for a deposit.',
      });

      const mail = await t.emails.waitFor(admin.email, (e) =>
        e.subject.startsWith('New report'),
      );
      expect(mail.subject).toBe('New report: Scam or asking for money');
      expect(mail.html).toContain('the listing “Biscuit” by Olive Owner');
      expect(mail.html).toContain('http://localhost:5500/admin/reports');

      const again = await adopter.agent
        .post('/reports')
        .send({ petId, reason: 'SPAM' })
        .expect(201);
      expect((again.body as Report).id).toBe(report.id);
      expect(await t.prisma.report.count({ where: { petId } })).toBe(1);
    });

    it('reports a person from a chat', async () => {
      const res = await owner.agent
        .post('/reports')
        .send({ userId: adopter.id, conversationId, reason: 'HARASSMENT' })
        .expect(201);
      const row = await t.prisma.report.findUniqueOrThrow({
        where: { id: (res.body as Report).id },
      });
      expect(row).toMatchObject({
        reportedUserId: adopter.id,
        petId: null,
        conversationId,
      });
    });

    it('validates what is being reported', async () => {
      const post = (s: Session, body: object) =>
        s.agent.post('/reports').send(body);

      await post(adopter, { reason: 'SCAM' }).expect(400);
      await post(adopter, { petId, reason: 'NOPE' }).expect(400);
      await post(owner, { petId, reason: 'SCAM' }).expect(400);
      await post(owner, { userId: owner.id, reason: 'SCAM' }).expect(400);
      await post(adopter, { petId: 'missing', reason: 'SCAM' }).expect(404);
      await post(adopter, {
        petId,
        userId: outsider.id,
        reason: 'SCAM',
      }).expect(400);
      // Someone else's chat can't be attached.
      await post(outsider, {
        userId: owner.id,
        conversationId,
        reason: 'SCAM',
      }).expect(403);
      await request(t.http)
        .post('/reports')
        .send({ petId, reason: 'SCAM' })
        .expect(401);
    });

    it('caps how many reports one person can file per hour', async () => {
      const spammer = await verifiedUser(t, { name: 'Pat Prolific' });
      await t.prisma.report.createMany({
        data: Array.from({ length: REPORTS_PER_HOUR }, () => ({
          reporterId: spammer.id,
          reportedUserId: outsider.id,
          reason: 'OTHER' as const,
          status: 'DISMISSED' as const,
        })),
      });
      await spammer.agent
        .post('/reports')
        .send({ userId: owner.id, reason: 'SPAM' })
        .expect(429);
      await t.prisma.report.deleteMany({ where: { reporterId: spammer.id } });
    });
  });

  describe('admin', () => {
    it('is admins only', async () => {
      await owner.agent.get('/admin/reports').expect(403);
      await owner.agent.post(`/admin/pets/${petId}/takedown`).expect(403);
      await owner.agent.post(`/admin/users/${adopter.id}/suspend`).expect(403);

      const res = await admin.agent.get('/admin/reports').expect(200);
      const reports = res.body as Array<{
        reason: string;
        reporter: { email: string };
        reportedUser: { id: string };
      }>;
      // Oldest first.
      expect(reports.map((r) => r.reason)).toEqual(['SCAM', 'HARASSMENT']);
      expect(reports[0].reporter.email).toBe(adopter.email);
      expect((await admin.agent.get('/users/me')).body).toMatchObject({
        role: 'ADMIN',
      });
    });

    it('dismisses a report once', async () => {
      const report = await t.prisma.report.findFirstOrThrow({
        where: { reason: 'HARASSMENT' },
      });
      const res = await admin.agent
        .post(`/admin/reports/${report.id}/dismiss`)
        .send({ note: 'Heated but fine.' })
        .expect(200);
      expect(res.body).toMatchObject({
        status: 'DISMISSED',
        resolutionNote: 'Heated but fine.',
        resolvedBy: { id: admin.id },
      });
      await admin.agent.post(`/admin/reports/${report.id}/dismiss`).expect(409);
      await admin.agent.post('/admin/reports/missing/dismiss').expect(404);

      const dismissed = await admin.agent
        .get('/admin/reports?status=DISMISSED')
        .expect(200);
      expect(dismissed.body).toHaveLength(1);
    });

    it('takes a listing down and keeps it down', async () => {
      const res = await admin.agent
        .post(`/admin/pets/${petId}/takedown`)
        .send({ note: 'Deposit scam.' })
        .expect(200);
      expect(res.body).toEqual({
        petId,
        status: 'REMOVED',
        resolvedReports: 1,
      });

      await request(t.http).get(`/pets/${petId}`).expect(404);
      await owner.agent
        .patch(`/pets/${petId}`)
        .send({ status: 'AVAILABLE' })
        .expect(403);
      // The chat about it stays readable.
      await adopter.agent.get(`/conversations/${conversationId}`).expect(200);
      expect(
        await t.prisma.report.count({
          where: { petId, status: 'ACTIONED', resolvedById: admin.id },
        }),
      ).toBe(1);
    });

    it('suspends an account everywhere', async () => {
      const scammer = await verifiedUser(t, { name: 'Sly Scammer' });
      const listing = await createPet(scammer, { name: 'Ghost' });
      const chat = await startConversation(adopter, listing.id);
      await adopter.agent
        .post('/reports')
        .send({ userId: scammer.id, reason: 'SCAM' })
        .expect(201);

      const res = await admin.agent
        .post(`/admin/users/${scammer.id}/suspend`)
        .send({})
        .expect(200);
      expect(res.body).toMatchObject({
        userId: scammer.id,
        removedListings: 1,
        resolvedReports: 1,
      });

      // Existing sessions, refresh and sign-in all stop.
      await scammer.agent.get('/users/me').expect(401);
      await scammer.agent.post('/auth/refresh').expect(401);
      const login = await request(t.http)
        .post('/auth/login')
        .send({ email: scammer.email, password: scammer.password })
        .expect(403);
      expect((login.body as ApiError).code).toBe('ACCOUNT_SUSPENDED');
      await t.prisma.user.update({
        where: { id: scammer.id },
        data: { googleId: `google-${scammer.id}` },
      });
      await expect(
        t.app.get(AuthService).loginWithGoogle({
          googleId: `google-${scammer.id}`,
          email: scammer.email,
          name: 'Sly Scammer',
          avatarUrl: null,
          emailVerified: true,
        }),
      ).rejects.toBeInstanceOf(AccountSuspendedException);

      // The other side keeps the thread but can't write into it.
      const sent = await send(adopter, 'Hello?', chat).expect(403);
      expect((sent.body as ApiError).message).toMatch(/no longer active/);
      const conv = await adopter.agent
        .get(`/conversations/${chat}`)
        .expect(200);
      expect((conv.body as Conversation).canMessage).toBe(false);

      await admin.agent.post(`/admin/users/${admin.id}/suspend`).expect(400);
      await admin.agent.post('/admin/users/nobody/suspend').expect(404);
    });
  });
});
