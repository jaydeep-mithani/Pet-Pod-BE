import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { App } from 'supertest/types';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';
import { CloudinaryService } from '../../src/cloudinary/cloudinary.service';
import { EmailService } from '../../src/email/email.service';
import { PrismaService } from '../../src/prisma/prisma.service';

export interface SentEmail {
  to: string;
  subject: string;
  html: string;
}

/** Records every email instead of sending it over SMTP. */
export class FakeEmailService {
  readonly sent: SentEmail[] = [];

  send(email: SentEmail): Promise<void> {
    this.sent.push(email);
    return Promise.resolve();
  }

  to(address: string): SentEmail[] {
    return this.sent.filter((e) => e.to === address.toLowerCase());
  }

  /** Some flows send email fire-and-forget; wait for it to arrive. */
  async waitFor(
    address: string,
    match: (e: SentEmail) => boolean = () => true,
    timeoutMs = 5000,
  ): Promise<SentEmail> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const found = this.to(address).filter(match).at(-1);
      if (found) return found;
      if (Date.now() > deadline) {
        throw new Error(
          `No matching email to ${address} within ${timeoutMs}ms`,
        );
      }
      await new Promise((r) => setTimeout(r, 25));
    }
  }
}

/** Stands in for Cloudinary: signing is local, deletions are recorded. */
export class FakeCloudinaryService {
  readonly deleted: string[] = [];

  signUpload(userId: string) {
    return {
      signature: 'test-signature',
      timestamp: Math.round(Date.now() / 1000),
      cloudName: 'test-cloud',
      apiKey: 'test-key',
      folder: `pet-pod/${userId}`,
      transformation: 'c_limit,w_2400,h_2400,q_auto,f_auto',
    };
  }

  deleteByPublicId(publicId: string): Promise<void> {
    this.deleted.push(publicId);
    return Promise.resolve();
  }
}

export interface TestApp {
  app: INestApplication<App>;
  http: App;
  prisma: PrismaService;
  emails: FakeEmailService;
  cloudinary: FakeCloudinaryService;
  close: () => Promise<void>;
}

export async function createTestApp(): Promise<TestApp> {
  const emails = new FakeEmailService();
  const cloudinary = new FakeCloudinaryService();

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(EmailService)
    .useValue(emails)
    .overrideProvider(CloudinaryService)
    .useValue(cloudinary)
    // Rate limits would make the suite flaky; they're per-IP and every
    // request here comes from 127.0.0.1.
    .overrideProvider(ThrottlerGuard)
    .useValue({ canActivate: () => true })
    .compile();

  const app = moduleRef.createNestApplication<INestApplication<App>>();
  configureApp(app);
  await app.init();

  return {
    app,
    http: app.getHttpServer(),
    prisma: app.get(PrismaService),
    emails,
    cloudinary,
    close: () => app.close(),
  };
}

/** Empties every table (fast, keeps the migrated schema). */
export async function resetDatabase(prisma: PrismaService): Promise<void> {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE "Report", "Block", "Message", "Conversation", "Photo", "Pet",
      "PasswordReset", "EmailVerification", "RefreshToken", "User"
    RESTART IDENTITY CASCADE
  `);
}
