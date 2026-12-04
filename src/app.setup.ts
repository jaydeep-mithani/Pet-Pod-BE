import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cookieParser from 'cookie-parser';

/**
 * HTTP-level app configuration shared by main.ts and the e2e tests, so the
 * tests exercise the same cookie parsing, validation and CORS rules as the
 * deployed server.
 */
export function configureApp(app: INestApplication): void {
  const config = app.get(ConfigService);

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
