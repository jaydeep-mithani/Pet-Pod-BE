import request from 'supertest';
import { createTestApp, resetDatabase, type TestApp } from '../utils/test-app';
import { createPet, signup, verifiedUser, type Session } from '../utils/users';

interface Conversation {
  id: string;
}
interface Message {
  id: string;
  body: string;
  senderId: string;
}

describe('Conversations and messages', () => {
  let t: TestApp;
  let owner: Session;
  let adopter: Session;
  let outsider: Session;
  let petId: string;

  beforeAll(async () => {
    t = await createTestApp();
    await resetDatabase(t.prisma);
    owner = await verifiedUser(t, { name: 'Owner' });
    adopter = await verifiedUser(t, { name: 'Adopter' });
    outsider = await verifiedUser(t, { name: 'Outsider' });
    petId = (await createPet(owner)).id;
  });
  afterAll(() => t.close());

  const start = (s: Session, id = petId) =>
    s.agent.post('/conversations').send({ petId: id });

  it('starts one conversation per adopter and pet (idempotent)', async () => {
    const first = await start(adopter).expect(200);
    const second = await start(adopter).expect(200);
    expect((second.body as Conversation).id).toBe(
      (first.body as Conversation).id,
    );
  });

  it('refuses to message yourself, unverified users, and unknown pets', async () => {
    await start(owner).expect(403);
    const unverified = await signup(t);
    await start(unverified).expect(403);
    await start(adopter, 'does-not-exist').expect(404);
  });

  it('exchanges messages, newest page first, and tracks read state', async () => {
    const conv = (await start(adopter).expect(200)).body as Conversation;

    await adopter.agent
      .post(`/conversations/${conv.id}/messages`)
      .send({ body: 'Hi! Is Biscuit still looking for a home?' })
      .expect(201);
    await owner.agent
      .post(`/conversations/${conv.id}/messages`)
      .send({ body: 'Yes! Want to meet this weekend?' })
      .expect(201);

    const page = await owner.agent
      .get(`/conversations/${conv.id}/messages`)
      .expect(200);
    const messages = (page.body as { messages: Message[] }).messages;
    expect(messages.map((m) => m.body)).toEqual(
      expect.arrayContaining([
        'Hi! Is Biscuit still looking for a home?',
        'Yes! Want to meet this weekend?',
      ]),
    );

    const ownerList = await owner.agent.get('/conversations').expect(200);
    const listed = (
      ownerList.body as (Conversation & { unreadCount: number })[]
    ).find((c) => c.id === conv.id)!;
    expect(listed.unreadCount).toBe(1);

    const read = await owner.agent
      .post(`/conversations/${conv.id}/read`)
      .expect(200);
    expect((read.body as { messageIds: string[] }).messageIds).toHaveLength(1);

    const after = await owner.agent.get('/conversations').expect(200);
    expect(
      (after.body as (Conversation & { unreadCount: number })[]).find(
        (c) => c.id === conv.id,
      )!.unreadCount,
    ).toBe(0);
  });

  it('validates message bodies', async () => {
    const conv = (await start(adopter).expect(200)).body as Conversation;
    await adopter.agent
      .post(`/conversations/${conv.id}/messages`)
      .send({ body: '' })
      .expect(400);
    await adopter.agent
      .post(`/conversations/${conv.id}/messages`)
      .send({ body: 'x'.repeat(2001) })
      .expect(400);
  });

  it('keeps outsiders out', async () => {
    const conv = (await start(adopter).expect(200)).body as Conversation;
    await outsider.agent.get(`/conversations/${conv.id}`).expect(403);
    await outsider.agent.get(`/conversations/${conv.id}/messages`).expect(403);
    await outsider.agent
      .post(`/conversations/${conv.id}/messages`)
      .send({ body: 'Let me in' })
      .expect(403);
    await request(t.http).get('/conversations').expect(401);
  });

  it('goes read-only when the other side deletes their account', async () => {
    const leaver = await verifiedUser(t, { name: 'Leaver' });
    const leaverPet = await createPet(leaver, { name: 'Pepper' });
    const conv = (await start(adopter, leaverPet.id).expect(200))
      .body as Conversation;
    await adopter.agent
      .post(`/conversations/${conv.id}/messages`)
      .send({ body: 'Hello Pepper’s owner' })
      .expect(201);

    await leaver.agent
      .delete('/users/me')
      .send({ password: leaver.password })
      .expect(200);

    // History stays readable for the adopter...
    const page = await adopter.agent
      .get(`/conversations/${conv.id}/messages`)
      .expect(200);
    expect((page.body as { messages: Message[] }).messages).toHaveLength(1);

    // ...but nobody can write into the void,
    const blocked = await adopter.agent
      .post(`/conversations/${conv.id}/messages`)
      .send({ body: 'Are you there?' })
      .expect(403);
    expect(blocked.body.message).toMatch(/deleted their account/);

    // and the removed listing can't start new conversations.
    await start(outsider, leaverPet.id).expect(404);
  });
});
