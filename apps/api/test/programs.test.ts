import type { LibraryDto, ProgramDto } from '@fm/domain';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { startApp, type TestApp } from './helpers.js';

type Client = ReturnType<TestApp['client']>;
let t: TestApp;
let admin: Client;
let adminId: string;
let basic: string;
let premium: string;

beforeAll(async () => { t = await startApp(); });
afterAll(() => t.app.close());

const service = async (name: string) => (await admin.post('/api/admin/catalog/services').send({ name, kind: 'ON_DEMAND', durationMin: null, capacity: null, active: true }).expect(201)).body.id as string;
const student = async (name: string, serviceId?: string) => {
  const { id } = await t.user(`${name}@mail.test`, 'STUDENT');
  if (serviceId) {
    const packageId = (await admin.post('/api/admin/catalog/packages').send({
      name: `Plan de ${name}`, base: true, validityDays: 30, visibility: 'PUBLIC', featured: false, active: true, items: [{ serviceId, quantity: null }], prices: { UYU: '900' },
    }).expect(201)).body.id;
    await admin.post(`/api/admin/users/${id}/plans`).send({ packageId, endsOn: '2027-01-15', reason: 'Prueba' }).expect(204);
  }
  return t.login(`${name}@mail.test`);
};
const video = async (title: string, serviceId = basic, status: 'PUBLISHED' | 'DRAFT' | 'UPLOADING' = 'PUBLISHED') => (await t.db.video.create({
  data: {
    title, status, uploadedById: adminId, assetId: randomUUID(), fileName: 'x.mp4', contentType: 'video/mp4', size: 10, seconds: 600, createdAt: new Date(),
    publishedAt: status === 'PUBLISHED' ? new Date() : null, services: { connect: { id: serviceId } },
  },
})).id;
const body = (videos: [string, number | null][], more = {}) => ({
  published: true, title: 'Core en 4 semanas', description: null, difficulty: 'BEGINNER', weeks: 4, videos: videos.map(([id, week]) => ({ id, week })), ...more,
});
const create = async (b: object, c = admin) => (await c.post('/api/admin/programs').send(b).expect(201)).body.id as string;
const get = async (id: string) => (await admin.get(`/api/admin/programs/${id}`).expect(200)).body as ProgramDto;
const programs = async (c: Client) => ((await c.get('/api/library').expect(200)).body as LibraryDto).programs;

beforeEach(async () => {
  await t.reset();
  t.at('2026-12-22T12:00:00Z');
  admin = (await t.staff('leandro@fm.test', 'ADMIN')).c;
  adminId = (await t.db.user.findUniqueOrThrow({ where: { email: 'leandro@fm.test' } })).id;
  [basic, premium] = [await service('Básica'), await service('Premium')];
});

it('guarda el orden dentro de cada semana y lo cambia al editar', async () => {
  const [a, b, c] = [await video('A'), await video('B'), await video('C')];
  const id = await create(body([[c, 2], [b, 1], [a, 1]]));
  expect((await get(id)).videos.map((v) => [v.title, v.week])).toEqual([['B', 1], ['A', 1], ['C', 2]]);
  await admin.put(`/api/admin/programs/${id}`).send(body([[a, null], [c, null]], { weeks: null, title: 'Core' })).expect(200);
  expect(await get(id)).toMatchObject({ title: 'Core', weeks: null, videos: [{ title: 'A', week: null }, { title: 'C', week: null }] });
  expect((await t.db.auditLog.findMany({ where: { entity: 'Program' }, orderBy: { id: 'asc' } })).map((x) => x.action)).toEqual(['program.published', 'program.updated']);
});

it('rechaza semanas que no van, repetidos y videos que no están', async () => {
  const a = await video('A');
  const bad = (b: object) => admin.post('/api/admin/programs').send(b).expect(400);
  await bad(body([[a, 5]]));
  await bad(body([[a, null]]));
  await bad(body([[a, 1]], { weeks: null }));
  await bad(body([[a, 1], [a, 2]]));
  await bad(body([[a, 1], [randomUUID(), 1]]));
  await bad(body([[await video('Subiendo', basic, 'UPLOADING'), 1]], { published: false }));
  // Publicado, tiene que haber algo para ver.
  await bad(body([[await video('Borrador', basic, 'DRAFT'), 1]]));
  await bad(body([]));
  expect(await t.db.program.count()).toBe(0);
  await create(body([], { published: false }));
});

it('el alumno ve solo los videos publicados que incluye su plan', async () => {
  const [a, p, draft] = [await video('A'), await video('P', premium), await video('Borrador', basic, 'DRAFT')];
  const id = await create(body([[p, 1], [draft, 1], [a, 2]]));
  await create(body([[p, 1]], { title: 'Solo premium' }));
  await create(body([[a, 1]], { title: 'Sin publicar', published: false }));
  const ana = await student('ana', basic);
  expect(await programs(ana)).toEqual([{ id, title: 'Core en 4 semanas', description: null, difficulty: 'BEGINNER', weeks: 4, videos: [{ id: a, week: 2 }] }]);
  expect((await programs(await student('eva', premium))).map((x) => x.title)).toEqual(['Solo premium', 'Core en 4 semanas']);
  expect(await programs(await student('leo'))).toEqual([]);
  // Estar en un programa no da acceso al video.
  await ana.get(`/api/library/${p}`).expect(403);

  // Si se retira el único video que veía, el programa desaparece.
  await admin.post(`/api/admin/videos/${a}/archive`).send({ reason: 'Se vuelve a grabar' }).expect(204);
  expect(await programs(ana)).toEqual([]);
});

it('Soporte arma y edita, pero no publica, despublica ni borra', async () => {
  const support = (await t.staff('ayuda@fm.test', 'SUPPORT')).c;
  const a = await video('A');
  await support.post('/api/admin/programs').send(body([[a, 1]])).expect(403);
  const id = await create(body([[a, 1]], { published: false }), support);
  await support.delete(`/api/admin/programs/${id}`).expect(403);
  await admin.put(`/api/admin/programs/${id}`).send(body([[a, 1]])).expect(200);
  await support.put(`/api/admin/programs/${id}`).send(body([[a, 2]])).expect(200);
  await support.put(`/api/admin/programs/${id}`).send(body([[a, 2]], { published: false })).expect(403);
  expect((await get(id)).published).toBe(true);

  await admin.delete(`/api/admin/programs/${id}`).expect(409);
  await admin.put(`/api/admin/programs/${id}`).send(body([[a, 2]], { published: false })).expect(200);
  await admin.delete(`/api/admin/programs/${id}`).expect(204);
  expect(await t.db.video.count({ where: { id: a } })).toBe(1);
});

it('no entran alumnos ni profesores, y borrar un video lo saca del programa', async () => {
  const a = await video('A');
  const old = await video('Viejo', basic, 'DRAFT');
  const id = await create(body([[a, 1], [old, 1]]));
  await t.user('caro@profes.test', 'TEACHER');
  for (const c of [await student('ana', basic), await t.login('caro@profes.test')]) {
    await c.get('/api/admin/programs').expect(403);
    await c.put(`/api/admin/programs/${id}`).send(body([[a, 1]])).expect(403);
  }
  await t.client().get('/api/admin/programs').expect(401);
  await admin.delete(`/api/admin/videos/${old}`).expect(204);
  expect((await get(id)).videos.map((v) => v.id)).toEqual([a]);
});
