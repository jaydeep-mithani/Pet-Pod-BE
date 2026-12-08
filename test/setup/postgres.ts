import { execFileSync } from 'child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { createServer } from 'net';
import { tmpdir } from 'os';
import { join, resolve } from 'path';

/**
 * Throwaway Postgres cluster for the e2e suite, built from the binaries that
 * ship in the `@embedded-postgres/<platform>-<arch>` npm package. No Docker
 * or system Postgres needed, and it never touches the Neon databases.
 *
 * The `embedded-postgres` JS wrapper is ESM-only, which Jest (CommonJS here)
 * can't load, so we drive initdb / pg_ctl directly. pg_ctl daemonizes the
 * server, so it survives between globalSetup and globalTeardown.
 */

const PLATFORM: Partial<Record<NodeJS.Platform, string>> = {
  win32: 'windows',
  linux: 'linux',
  darwin: 'darwin',
};

function binDir(): string {
  const platform = PLATFORM[process.platform];
  if (!platform) {
    throw new Error(`No embedded Postgres build for ${process.platform}`);
  }
  const dir = resolve(
    __dirname,
    '../../node_modules/@embedded-postgres',
    `${platform}-${process.arch}`,
    'native/bin',
  );
  if (!existsSync(dir)) {
    throw new Error(
      `Postgres binaries not found at ${dir}. Run "npm install" (embedded-postgres is a devDependency).`,
    );
  }
  return dir;
}

function bin(name: string): string {
  return join(binDir(), process.platform === 'win32' ? `${name}.exe` : name);
}

function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolvePort(port));
    });
  });
}

export interface TestPostgres {
  url: string;
  dataDir: string;
}

export async function startPostgres(): Promise<TestPostgres> {
  const dataDir = mkdtempSync(join(tmpdir(), 'petpod-test-pg-'));
  const port = await freePort();
  const pwFile = `${dataDir}.pw`;
  writeFileSync(pwFile, 'postgres\n');

  try {
    execFileSync(
      bin('initdb'),
      [
        '-D',
        dataDir,
        '-U',
        'postgres',
        `--pwfile=${pwFile}`,
        '--auth=scram-sha-256',
        '-E',
        'UTF8',
        '--no-locale',
      ],
      { stdio: 'pipe' },
    );
  } finally {
    rmSync(pwFile, { force: true });
  }

  execFileSync(
    bin('pg_ctl'),
    [
      'start',
      '-D',
      dataDir,
      '-w',
      '-t',
      '60',
      '-l',
      join(dataDir, 'server.log'),
      // Loopback only; fsync off is safe for a throwaway cluster and much
      // faster on Windows.
      '-o',
      `-p ${port} -h 127.0.0.1 -c fsync=off -c synchronous_commit=off -c full_page_writes=off`,
    ],
    // Not 'pipe': the daemonized server inherits pg_ctl's handles, and
    // execFileSync would wait on those pipes forever. Output goes to -l.
    { stdio: 'ignore' },
  );

  return {
    url: `postgresql://postgres:postgres@127.0.0.1:${port}/postgres?schema=public`,
    dataDir,
  };
}

export function stopPostgres(pg: TestPostgres): void {
  try {
    execFileSync(
      bin('pg_ctl'),
      ['stop', '-D', pg.dataDir, '-m', 'fast', '-w'],
      {
        stdio: 'pipe',
      },
    );
  } finally {
    rmSync(pg.dataDir, { recursive: true, force: true });
  }
}
