import { execSync } from 'child_process';
import { resolve } from 'path';
import { startPostgres, type TestPostgres } from './postgres';

declare global {
  var __PETPOD_TEST_PG__: TestPostgres | undefined;
}

/**
 * Runs once before the e2e suite: starts a throwaway Postgres (unless
 * TEST_DATABASE_URL points at one you manage yourself), applies every Prisma
 * migration, and hands the URL to the test workers via process.env.
 */
export default async function globalSetup(): Promise<void> {
  let url = process.env.TEST_DATABASE_URL;
  if (!url) {
    const pg = await startPostgres();
    globalThis.__PETPOD_TEST_PG__ = pg;
    url = pg.url;
  }

  process.env.DATABASE_URL = url;

  execSync('npx prisma migrate deploy', {
    cwd: resolve(__dirname, '../..'),
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
}
