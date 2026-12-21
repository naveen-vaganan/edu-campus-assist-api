import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);

  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );

  const origins = config.get<string[]>('corsOrigins') ?? [];
  app.enableCors({ origin: origins.length ? origins : true });
  app.enableShutdownHooks();

  const port = config.get<number>('port') ?? 8080;
  await app.listen(port, '0.0.0.0');
  Logger.log(`CampusAssist API listening on port ${port}`, 'Bootstrap');
}

void bootstrap();
