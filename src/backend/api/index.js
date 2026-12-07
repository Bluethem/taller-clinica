import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import express from 'express';
import session from 'express-session';
import passport from 'passport';
import { AppModule } from '../dist/app.module.js';
import { createSessionOptions } from '../dist/seguridad/session.config.js';

const server = express();
let ready;

async function bootstrap() {
  const app = await NestFactory.create(AppModule, new ExpressAdapter(server));
  const corsOrigin = process.env.CORS_ORIGIN ?? 'http://localhost:3000';
  app.enableCors({
    origin: corsOrigin,
    credentials: true,
  });
  app.use(session(createSessionOptions()));
  app.use(passport.initialize());
  app.use(passport.session());
  await app.init();
}

export default async function handler(req, res) {
  try {
    if (!ready) ready = bootstrap();
    await ready;
    server(req, res);
  } catch (error) {
    console.error('[api] bootstrap failed', error);
    res.statusCode = 500;
    res.end('Bootstrap failed');
  }
}
