import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cookieParser from 'cookie-parser';
import type { Express } from 'express';

const logger = new Logger('AppSetup');

// Cap hop count so a misconfigured large integer can't effectively behave like
// `trust proxy: true` and let clients spoof X-Forwarded-For.
const MAX_TRUST_PROXY_HOPS = 10;

/**
 * Parse TRUST_PROXY strictly as a hop count (or disabled). Fails closed to
 * `false` on unsafe/invalid values such as `true`, negative numbers, floats,
 * or absurdly large hop counts so clients cannot spoof X-Forwarded-For.
 */
export function parseTrustProxy(raw?: string): number | false {
  const value = raw?.trim();
  if (!value || value === '0' || value.toLowerCase() === 'false') {
    return false;
  }
  if (/^[1-9]\d*$/.test(value)) {
    const hops = Number(value);
    if (hops <= MAX_TRUST_PROXY_HOPS) {
      return hops;
    }
  }
  logger.warn(
    `Ignoring invalid/unsafe TRUST_PROXY value "${value}"; expected 0, false, or an integer hop count between 1 and ${MAX_TRUST_PROXY_HOPS}. Falling back to false.`,
  );
  return false;
}

/**
 * HTTP-level app configuration shared by main.ts and the e2e tests, so the
 * tests exercise the same proxy trust, cookie parsing, validation and CORS
 * rules as the deployed server.
 */
export function configureApp(app: INestApplication): void {
  const config = app.get(ConfigService);

  const trustProxy = parseTrustProxy(config.get<string>('TRUST_PROXY'));
  const expressApp = app.getHttpAdapter().getInstance() as Express;
  expressApp.set('trust proxy', trustProxy);

  app.use(cookieParser());

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const allowlist =
    config
      .get<string>('FRONTEND_ORIGINS')
      ?.split(',')
      .map((s) => s.trim())
      .filter(Boolean) ?? [];
  const isDev = config.get<string>('NODE_ENV') !== 'production';
  const localhostPattern = /^https?:\/\/localhost(?::\d+)?$/;

  type CorsCallback = (err: Error | null, allow?: boolean) => void;
  app.enableCors({
    origin: (origin: string | undefined, callback: CorsCallback) => {
      if (!origin) return callback(null, true);
      if (allowlist.includes(origin)) return callback(null, true);
      if (isDev && localhostPattern.test(origin)) return callback(null, true);
      callback(new Error(`CORS: origin ${origin} is not allowed`), false);
    },
    credentials: true,
  });
}
