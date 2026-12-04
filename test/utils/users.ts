import request from 'supertest';
import type TestAgent from 'supertest/lib/agent';
import type { TestApp } from './test-app';

/** Medium+ strength under the shared server/client password policy. */
export const PASSWORD = 'Correct-Horse-42!';
export const OTHER_PASSWORD = 'Battery-Staple-77?';

let counter = 0;
export function uniqueEmail(label = 'user'): string {
  counter += 1;
  return `${label}-${Date.now()}-${counter}@example.test`;
}

export interface Session {
  /** Cookie-persisting client: behaves like one browser/device. */
  agent: TestAgent;
  id: string;
  email: string;
  password: string;
  name: string;
}

export async function signup(
  t: TestApp,
  opts: { email?: string; password?: string; name?: string } = {},
): Promise<Session> {
  const email = opts.email ?? uniqueEmail();
  const password = opts.password ?? PASSWORD;
  const name = opts.name ?? 'Test User';
  const agent = request.agent(t.http);
  const res = await agent
    .post('/auth/signup')
    .send({ email, password, name })
    .expect(201);
  const body = res.body as { user: { id: string } };
  return { agent, id: body.user.id, email, password, name };
}

/** A second device signing in to an existing account. */
export async function login(t: TestApp, s: Session): Promise<TestAgent> {
  const agent = request.agent(t.http);
  await agent
    .post('/auth/login')
    .send({ email: s.email, password: s.password })
    .expect(200);
  return agent;
}

/** Pull the 6-digit code out of the latest verification email. */
export async function latestVerificationCode(
  t: TestApp,
  email: string,
): Promise<string> {
  const mail = await t.emails.waitFor(email, (e) => /\b\d{6}\b/.test(e.html));
  return /\b(\d{6})\b/.exec(mail.html)![1];
}

export async function verifyEmail(t: TestApp, s: Session): Promise<void> {
  await s.agent.post('/auth/verify/send').expect(200);
  const code = await latestVerificationCode(t, s.email);
  await s.agent.post('/auth/verify/check').send({ code }).expect(200);
}

export async function verifiedUser(
  t: TestApp,
  opts: { name?: string } = {},
): Promise<Session> {
  const s = await signup(t, opts);
  await verifyEmail(t, s);
  return s;
}

/**
 * Turn an existing session into a "Google-only" account (no password, linked
 * Google ID) — the same DB shape the Google OAuth signup produces, without
 * talking to Google.
 */
export async function makeGoogleOnly(t: TestApp, s: Session): Promise<void> {
  await t.prisma.user.update({
    where: { id: s.id },
    data: { passwordHash: null, googleId: `google-${s.id}` },
  });
}

export const PET = {
  name: 'Biscuit',
  species: 'DOG',
  breed: 'Beagle',
  ageMonths: 18,
  size: 'MEDIUM',
  shortDescription: 'Friendly beagle who loves long walks.',
  city: 'Austin',
  region: 'TX',
  country: 'US',
} as const;

export async function createPet(
  s: Session,
  overrides: Record<string, unknown> = {},
): Promise<{ id: string; status: string; [k: string]: unknown }> {
  const res = await s.agent
    .post('/pets')
    .send({ ...PET, ...overrides })
    .expect(201);
  return res.body as { id: string; status: string };
}
