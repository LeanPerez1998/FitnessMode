import EmbeddedPostgres from 'embedded-postgres';
import { execSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** PostgreSQL de verdad: las pruebas dependen de sus bloqueos e índices. */
export default async function setup() {
  const pg = new EmbeddedPostgres({
    databaseDir: mkdtempSync(join(tmpdir(), 'fz-pg-')), user: 'postgres', password: 'postgres', port: 54330, persistent: false,
    initdbFlags: ['--encoding=UTF8', '--locale=C'], onLog: () => {}, onError: () => {},
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase('test');
  process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:54330/test';
  Object.assign(process.env, { NODE_ENV: 'test', WEB_URL: 'http://localhost:3000', APP_SECRET: 'secreto-solo-para-las-pruebas-123456' });
  execSync('npx prisma migrate deploy', { stdio: 'pipe', env: process.env });
  return () => pg.stop();
}
