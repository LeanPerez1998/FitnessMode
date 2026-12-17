import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule, configureApp } from './app.js';
import { CONFIG, type Config } from './config.js';

const app = await NestFactory.create(AppModule, { bodyParser: false });
configureApp(app);
app.enableShutdownHooks();
// Vercel espera el puerto 3000 cuando no define PORT; en local el valor por defecto es 4000.
const port = process.env.VERCEL && !process.env.PORT ? 3000 : app.get<Config>(CONFIG).PORT;
await app.listen(port);
