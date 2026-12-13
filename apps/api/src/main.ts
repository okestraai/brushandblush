import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { loadEnv } from '@bb/config';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  // rawBody: payment webhooks verify signatures over the exact bytes (CHK-7).
  const app = await NestFactory.create(AppModule, { rawBody: true });
  configureApp(app, env);
  await app.listen(env.API_PORT, '0.0.0.0');
  console.log(`Brush & Blush API listening on :${env.API_PORT}`);
}

bootstrap().catch((err) => {
  console.error(err);
  process.exit(1);
});
