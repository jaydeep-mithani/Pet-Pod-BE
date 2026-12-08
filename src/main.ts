import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);

  configureApp(app);

  if (config.get<string>('SWAGGER_ENABLED') === 'true') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Pet Pod API')
      .setDescription('REST + WebSocket API for the Pet Pod rehoming platform.')
      .setVersion('1.0')
      .addCookieAuth('pp_access', {
        type: 'apiKey',
        in: 'cookie',
        name: 'pp_access',
      })
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document, {
      swaggerOptions: { persistAuthorization: true },
    });
  }

  const port = Number(config.get('PORT') ?? 4000);
  await app.listen(port);
  console.log(`Pet Pod API listening on http://localhost:${port}`);
}

void bootstrap();
