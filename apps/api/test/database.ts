import EmbeddedPostgres from 'embedded-postgres';
import { execSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installed, LOCAL, startLivekit } from '../../../scripts/livekit.mjs';

/** PostgreSQL de verdad: las pruebas dependen de sus bloqueos e índices. */
export default async function setup() {
  const pg = new EmbeddedPostgres({
    databaseDir: mkdtempSync(join(tmpdir(), 'fm-pg-')), user: 'postgres', password: 'postgres', port: 54330, persistent: false,
    initdbFlags: ['--encoding=UTF8', '--locale=C'], postgresFlags: ['-c', 'timezone=UTC'], onLog: () => {}, onError: () => {},
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase('test');
  process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:54330/test';
  Object.assign(process.env, { NODE_ENV: 'test', WEB_URL: 'http://localhost:3000', APP_SECRET: 'secreto-solo-para-las-pruebas-123456' });
  execSync('npx prisma migrate deploy', { stdio: 'pipe', env: process.env });
  // Video de verdad: que un alumno no reciba a otro lo decide el servidor, no se puede probar con una imitación.
  const livekit = installed() ? await startLivekit(7890) : null;
  if (livekit) Object.assign(process.env, LOCAL, { LIVEKIT_URL: livekit.url });
  return async () => { livekit?.stop(); await pg.stop(); };
}
