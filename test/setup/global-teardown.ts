import { stopPostgres } from './postgres';

export default function globalTeardown(): void {
  const pg = globalThis.__PETPOD_TEST_PG__;
  if (pg) stopPostgres(pg);
}
