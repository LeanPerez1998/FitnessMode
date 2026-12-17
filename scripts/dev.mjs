// Levanta todo: PostgreSQL local, migraciones, datos de ejemplo, API y portales.
import EmbeddedPostgres from 'embedded-postgres';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnvFile } from 'node:process';
import { installed, LOCAL, startLivekit } from './livekit.mjs';

const root = resolve(import.meta.dirname, '..');
const envFile = resolve(root, '.env');
if (!existsSync(envFile)) {
  writeFileSync(envFile, `${readFileSync(resolve(root, '.env.example'), 'utf8')}\nAPP_SECRET=${randomBytes(32).toString('hex')}\n`);
  console.log('Creé .env con los valores de desarrollo.');
}
loadEnvFile(envFile);
process.env.NODE_ENV = 'development';

const url = new URL(process.env.DATABASE_URL);
if (url.hostname !== '127.0.0.1') throw new Error('pnpm dev solo usa la base local. Revisá DATABASE_URL en .env.');
delete process.env.DIRECT_URL;

const databaseDir = resolve(root, '.data/pg');
// En UTC, como Supabase: Prisma lee las horas sin su zona.
const pg = new EmbeddedPostgres({
  databaseDir, user: url.username, password: url.password, port: Number(url.port), persistent: true,
  initdbFlags: ['--encoding=UTF8', '--locale=C'], postgresFlags: ['-c', 'timezone=UTC'], onLog: () => {}, onError: (e) => e && console.error(String(e)),
});
const fresh = !existsSync(resolve(databaseDir, 'PG_VERSION'));
if (fresh) await pg.initialise();
await pg.start();
if (fresh) await pg.createDatabase(url.pathname.slice(1));

const children = [];
if (!process.env.LIVEKIT_URL) {
  if (installed()) {
    try {
      const { url, child } = await startLivekit();
      children.push(child);
      Object.assign(process.env, LOCAL, { LIVEKIT_URL: url });
    } catch (e) {
      console.error(`Clases en vivo apagadas. ${e.message}`);
    }
  } else console.log('Clases en vivo apagadas: corré `pnpm livekit` una vez para descargar el servidor de video.');
}
let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const c of children) {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
    else c.kill('SIGTERM');
  }
  await pg.stop();
  process.exit(code);
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());

const run = (command) => {
  if (spawnSync(command, { cwd: root, stdio: 'inherit', shell: true }).status !== 0) throw new Error(`Falló: ${command}`);
};
try {
  run('pnpm -F @fm/api build');
  run('pnpm -F @fm/api migrate');
  run('pnpm -F @fm/api admin seed');
} catch (e) {
  console.error(e.message);
  await stop(1);
}
for (const [command, port] of [['pnpm -F @fm/api dev', '4000'], ['pnpm -F @fm/web dev', '3000']]) {
  const child = spawn(command, { cwd: root, stdio: 'inherit', shell: true, env: { ...process.env, PORT: port } });
  child.on('exit', (code) => stop(code ?? 1));
  children.push(child);
}
console.log('\nPortales: http://localhost:3000 · Correo de prueba: http://localhost:3000/dev/correo · API: http://localhost:4000/api/docs\n');
