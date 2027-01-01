import { Controller, Get, Logger, Req } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { Throttle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { Request } from 'express';
import request from 'supertest';
import type { Server } from 'http';
import { configureApp, parseTrustProxy } from './app.setup';
import { AuthController } from './auth/auth.controller';

@Controller('probe')
class ProbeController {
  @Throttle({ default: { limit: 2, ttl: 60_000 } })
  @Get()
  probe(@Req() req: Request) {
    return { ip: req.ip };
  }
}

async function createProbeApp(env: Record<string, string>) {
  const mod = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({
        isGlobal: true,
        ignoreEnvFile: true,
        load: [() => env],
      }),
      ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 120 }]),
    ],
    controllers: [ProbeController],
    providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
  }).compile();

  const app = mod.createNestApplication();
  configureApp(app);
  await app.init();
  return app;
}

describe('parseTrustProxy', () => {
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    warnSpy = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it.each([undefined, '', '   ', '0', 'false', 'FALSE'])(
    'returns false for %j',
    (raw) => {
      expect(parseTrustProxy(raw)).toBe(false);
      expect(warnSpy).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['1', 1],
    [' 2 ', 2],
    ['10', 10],
  ])('parses valid hop count %j as %i', (raw, expected) => {
    expect(parseTrustProxy(raw)).toBe(expected);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it.each(['true', 'all', 'loopback', '-1', '1.5', '11', '100', '01', 'abc'])(
    'fails closed to false on unsafe/invalid value %j',
    (raw) => {
      expect(parseTrustProxy(raw)).toBe(false);
      expect(warnSpy).toHaveBeenCalledTimes(1);
    },
  );
});

describe('configureApp trust proxy + ThrottlerGuard', () => {
  it('ignores X-Forwarded-For when TRUST_PROXY is disabled', async () => {
    const app = await createProbeApp({ TRUST_PROXY: '0' });
    const http = app.getHttpServer() as Server;
    try {
      const r1 = await request(http)
        .get('/probe')
        .set('X-Forwarded-For', '203.0.113.10')
        .expect(200);
      const r2 = await request(http)
        .get('/probe')
        .set('X-Forwarded-For', '203.0.113.20')
        .expect(200);
      // Both share the direct socket IP, so the 3rd request hits the limit of 2.
      expect((r1.body as { ip: string }).ip).toBe(
        (r2.body as { ip: string }).ip,
      );
      await request(http)
        .get('/probe')
        .set('X-Forwarded-For', '203.0.113.30')
        .expect(429);
    } finally {
      await app.close();
    }
  });

  it('gives different visitors separate limits and ignores spoofed X-Forwarded-For (TRUST_PROXY=1)', async () => {
    const app = await createProbeApp({ TRUST_PROXY: '1' });
    const http = app.getHttpServer() as Server;
    try {
      // Visitor A uses up their limit of 2.
      const a1 = await request(http)
        .get('/probe')
        .set('X-Forwarded-For', '203.0.113.10')
        .expect(200);
      expect((a1.body as { ip: string }).ip).toBe('203.0.113.10');

      await request(http)
        .get('/probe')
        .set('X-Forwarded-For', '203.0.113.10')
        .expect(200);

      // Visitor A trying to spoof a different leftmost IP is still blocked.
      await request(http)
        .get('/probe')
        .set('X-Forwarded-For', '1.2.3.4, 203.0.113.10')
        .expect(429);

      // Visitor B on a different network still has a fresh limit.
      const b1 = await request(http)
        .get('/probe')
        .set('X-Forwarded-For', '203.0.113.20')
        .expect(200);
      expect((b1.body as { ip: string }).ip).toBe('203.0.113.20');
    } finally {
      await app.close();
    }
  });

  it('supports two proxy hops without trusting spoofed entries (TRUST_PROXY=2)', async () => {
    const app = await createProbeApp({ TRUST_PROXY: '2' });
    const http = app.getHttpServer() as Server;
    try {
      const res = await request(http)
        .get('/probe')
        .set('X-Forwarded-For', '1.2.3.4, 203.0.113.10, 198.51.100.5')
        .expect(200);
      expect((res.body as { ip: string }).ip).toBe('203.0.113.10');
    } finally {
      await app.close();
    }
  });
});

describe('AuthController throttle limits', () => {
  it('applies stricter rate limits to signup and login', () => {
    const signupHandler = Object.getOwnPropertyDescriptor(
      AuthController.prototype,
      'signup',
    )?.value as object;
    const loginHandler = Object.getOwnPropertyDescriptor(
      AuthController.prototype,
      'login',
    )?.value as object;

    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', signupHandler)).toBe(
      5,
    );
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', signupHandler)).toBe(
      60_000,
    );
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', loginHandler)).toBe(
      10,
    );
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', loginHandler)).toBe(
      60_000,
    );
  });
});
