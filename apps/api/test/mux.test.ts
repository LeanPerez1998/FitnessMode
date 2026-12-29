import type { LibraryVideoDto, VideosPageDto } from '@fm/domain';
import { jwtVerify } from 'jose';
import { createPublicKey, generateKeyPairSync } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { startApp, type TestApp } from './helpers.js';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const KEYS = { MUX_TOKEN_ID: 'id', MUX_TOKEN_SECRET: 'secreto', MUX_SIGNING_KEY: 'firma', MUX_PRIVATE_KEY: Buffer.from(privateKey.export({ type: 'pkcs1', format: 'pem' })).toString('base64') };
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9]);
const SIZE = 1000;

/** Imita las respuestas de Mux que se vieron contra el servicio real. */
const mux = {
  down: false, uploads: new Map<string, { status: string; received: number; asset_id?: string }>(), assets: new Map<string, { status: string; duration?: number }>(), created: [] as any[], n: 0,
  arrive(id: string, status = 'preparing') { const a = `asset${id}`; mux.uploads.set(id, { status: 'asset_created', received: SIZE, asset_id: a }); mux.assets.set(a, { status }); return a; },
};
const reply = (status: number, data?: unknown, headers = {}) => new Response(data === undefined ? null : JSON.stringify({ data }), { status, headers });
async function fakeFetch(input: string | URL | Request, init: RequestInit = {}) {
  const url = new URL(String(input));
  if (mux.down) return new Response('caído', { status: 500 });
  if (url.host === 'image.mux.com') return new Response(JPEG);
  if (url.host === 'carga.test') {
    const { received } = mux.uploads.get(url.pathname.slice(1))!;
    return received === SIZE ? reply(200) : reply(308, undefined, received ? { range: `bytes=0-${received - 1}` } : {});
  }
  const [, , , kind, id, action] = url.pathname.split('/');
  if (kind === 'uploads') {
    if (init.method === 'POST') {
      const created = `up${++mux.n}`;
      mux.created.push(JSON.parse(init.body as string));
      mux.uploads.set(created, { status: 'waiting', received: 0 });
      return reply(201, { id: created, url: `https://carga.test/${created}`, status: 'waiting' });
    }
    const u = mux.uploads.get(id!);
    if (!u) return reply(404);
    if (action === 'cancel') u.status = 'cancelled';
    return reply(200, { id, url: `https://carga.test/${id}`, ...u });
  }
  const a = mux.assets.get(id!);
  if (!a) return reply(404);
  if (init.method === 'DELETE') { mux.assets.delete(id!); return reply(204); }
  return reply(200, { id, ...a, playback_ids: [{ id: `play-${id}`, policy: 'signed' }] });
}

let t: TestApp;
let admin: ReturnType<TestApp['client']>;
beforeAll(async () => { t = await startApp(KEYS); });
afterAll(() => t.app.close());
afterEach(() => { vi.unstubAllGlobals(); });
beforeEach(async () => {
  Object.assign(mux, { down: false, uploads: new Map(), assets: new Map(), created: [], n: 0 });
  vi.stubGlobal('fetch', fakeFetch);
  await t.reset();
  t.at('2026-12-28T12:00:00Z');
  admin = (await t.staff('leandro@fm.test', 'ADMIN')).c;
});

const start = async () => (await admin.post('/api/admin/videos').send({ fileName: 'fuerza.mov', contentType: 'video/quicktime', size: SIZE }).expect(201)).body as { id: string; upload: { url: string; offset: number; chunk: number } };
const uploaded = (id: string) => admin.post(`/api/admin/videos/${id}/uploaded`).send({ seconds: null, poster: null });
const list = async () => (await admin.get('/api/admin/videos').expect(200)).body as VideosPageDto;
const row = (id: string) => t.db.video.findUniqueOrThrow({ where: { id } });

it('sube a Mux, espera a que se procese y se reproduce con un enlace firmado que dura más que el video', async () => {
  const service = (await admin.post('/api/admin/catalog/services').send({ name: 'Biblioteca', kind: 'ON_DEMAND', durationMin: null, capacity: null, active: true }).expect(201)).body.id;
  const { id, upload } = await start();
  expect(upload).toMatchObject({ url: 'https://carga.test/up1', offset: 0 });
  // Mux solo acepta partes múltiplo de 256 KB.
  expect(upload.chunk % (256 * 1024)).toBe(0);
  // Nunca públicos: con el enlace solo no alcanza.
  expect(mux.created[0]).toMatchObject({ cors_origin: 'http://localhost:3000', new_asset_settings: { playback_policies: ['signed'], video_quality: 'basic', max_resolution_tier: '1080p' } });

  await uploaded(id).expect(409);
  const asset = mux.arrive('up1');
  await uploaded(id).expect(204);
  expect(await row(id)).toMatchObject({ status: 'PROCESSING', assetId: asset, playbackId: `play-${asset}` });
  await admin.get(`/api/admin/videos/${id}/preview`).expect(409);
  await admin.post(`/api/admin/videos/${id}/publish`).expect(409);
  expect((await list()).items[0]!.status).toBe('PROCESSING');

  mux.assets.set(asset, { status: 'ready', duration: 5400.4 });
  // Duración e imagen salen de Mux si el navegador no pudo leer el archivo.
  expect((await list()).items[0]).toMatchObject({ status: 'DRAFT', seconds: 5400, poster: `/api/videos/${id}/poster` });
  await admin.post(`/api/admin/videos/${id}/publish`).expect(204);

  const pack = (await admin.post('/api/admin/catalog/packages').send({ name: 'Videos', base: true, validityDays: 30, visibility: 'PUBLIC', featured: false, active: true, items: [{ serviceId: service, quantity: null }], prices: { UYU: '900' } }).expect(201)).body.id;
  const ana = await t.user('ana@mail.test', 'STUDENT');
  await admin.post(`/api/admin/users/${ana.id}/plans`).send({ packageId: pack, endsOn: '2027-01-15', reason: 'Prueba' }).expect(204);
  const { playback } = (await (await t.login('ana@mail.test')).get(`/api/library/${id}`).expect(200)).body as LibraryVideoDto;
  expect(playback.hls).toBe(true);
  const url = new URL(playback.url);
  expect(url.origin + url.pathname).toBe(`https://stream.mux.com/play-${asset}.m3u8`);
  const { payload } = await jwtVerify(url.searchParams.get('token')!, createPublicKey(privateKey), { currentDate: new Date('2026-12-28T12:00:00Z') });
  expect(payload).toMatchObject({ sub: `play-${asset}`, aud: 'v', kid: 'firma', exp: Date.parse('2026-12-28T17:30:00Z') / 1000 });
});

it('una carga cortada sigue desde lo que guardó Mux, y si venció empieza otra', async () => {
  const { id } = await start();
  const resume = async () => (await admin.get(`/api/admin/videos/${id}/upload`).expect(200)).body;
  expect((await resume()).offset).toBe(0);
  mux.uploads.get('up1')!.received = 600;
  expect(await resume()).toMatchObject({ url: 'https://carga.test/up1', offset: 600 });
  mux.uploads.get('up1')!.status = 'timed_out';
  expect(await resume()).toMatchObject({ url: 'https://carga.test/up2', offset: 0 });
  expect((await row(id)).assetId).toBe('up2');
  // Llegó entero pero se cerró la ventana antes de avisar.
  mux.arrive('up2', 'ready');
  expect((await resume()).offset).toBe(SIZE);
  await uploaded(id).expect(204);
  expect((await row(id)).status).toBe('DRAFT');
});

it('si Mux no puede leer el archivo se avisa, y borrar limpia Mux en cualquier punto', async () => {
  const { id } = await start();
  const asset = mux.arrive('up1');
  await uploaded(id).expect(204);
  mux.assets.set(asset, { status: 'errored' });
  expect((await list()).items[0]!.status).toBe('FAILED');
  await admin.post(`/api/admin/videos/${id}/publish`).expect(409);

  // Si Mux no responde no se pierde el rastro del archivo, y la lista se sigue viendo.
  mux.down = true;
  await admin.delete(`/api/admin/videos/${id}`).expect(502);
  expect((await list()).total).toBe(1);
  mux.down = false;
  await admin.delete(`/api/admin/videos/${id}`).expect(204);
  expect(mux.assets.size).toBe(0);

  const waiting = await start();
  await admin.delete(`/api/admin/videos/${waiting.id}`).expect(204);
  expect(mux.uploads.get('up2')!.status).toBe('cancelled');
  const arrived = await start();
  mux.arrive('up3');
  await admin.delete(`/api/admin/videos/${arrived.id}`).expect(204);
  expect(mux.assets.size).toBe(0);
  expect((await list()).total).toBe(0);
});

it('en producción se enciende solo con las cuatro claves válidas', async () => {
  await t.user('ana@mail.test', 'STUDENT');
  for (const [keys, on] of [[KEYS, true], [{ ...KEYS, MUX_SIGNING_KEY: '' }, false], [{ ...KEYS, MUX_PRIVATE_KEY: 'rota' }, false]] as const) {
    const prod = await startApp({ NODE_ENV: 'production', ...keys });
    try {
      const c = prod.client();
      await c.post('/api/auth/login').send({ email: 'ana@mail.test', password: 'clave-de-prueba-1' }).expect(200);
      expect((await c.get('/api/auth/me').expect(200)).body.videos).toBe(on);
    } finally { await prod.app.close(); }
  }
});
