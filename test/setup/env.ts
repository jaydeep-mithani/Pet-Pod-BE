/**
 * Runs in every e2e worker before any module is imported. Supplies the whole
 * environment explicitly (AppModule ignores .env when NODE_ENV=test) and
 * refuses to run against anything but a local database.
 */
const url = process.env.DATABASE_URL ?? '';
const host = /@([^:/?]+)/.exec(url)?.[1];
if (!host || !['127.0.0.1', 'localhost'].includes(host)) {
  throw new Error(
    `Refusing to run e2e tests: DATABASE_URL must point at a local database (got host "${host ?? 'none'}").`,
  );
}

Object.assign(process.env, {
  NODE_ENV: 'test',
  APP_URL: 'http://localhost:5500',
  FRONTEND_ORIGINS: '',
  COOKIE_SECURE: 'false',
  COOKIE_DOMAIN: '',
  JWT_ACCESS_SECRET: 'test-access-secret-0123456789abcdef',
  JWT_REFRESH_SECRET: 'test-refresh-secret-0123456789abcdef',
  JWT_ACCESS_EXPIRES_IN: '15m',
  JWT_REFRESH_EXPIRES_IN: '30d',
  // Placeholders: EmailService and CloudinaryService are replaced with fakes
  // in createTestApp(), and the Google strategy only needs them to exist.
  SMTP_HOST: 'smtp.invalid',
  SMTP_PORT: '465',
  SMTP_USER: 'test@petpod.invalid',
  SMTP_PASS: 'unused',
  EMAIL_FROM: 'Pet Pod <test@petpod.invalid>',
  CLOUDINARY_CLOUD_NAME: 'test-cloud',
  CLOUDINARY_API_KEY: 'test-key',
  CLOUDINARY_API_SECRET: 'test-secret',
  GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'test-client-secret',
  GOOGLE_CALLBACK_URL: 'http://localhost:4100/auth/google/callback',
  SWAGGER_ENABLED: 'false',
});
