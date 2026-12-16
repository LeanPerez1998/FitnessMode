import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule, configureApp } from './app.js';
import { CONFIG, type Config } from './config.js';

const app = await NestFactory.create(AppModule, { bodyParser: false });
configureApp(app);
app.enableShutdownHooks();
await app.listen(app.get<Config>(CONFIG).PORT);
