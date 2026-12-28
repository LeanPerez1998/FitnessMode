import type { LibraryDto, LibraryVideoDto, VideosPageDto } from '@fm/domain';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './helpers.js';

type Client = ReturnType<TestApp['client']>;
let t: TestApp;
let admin: Client;
let teacher: Client;
let teacherId: string;
let library: string;
let pack: string;

beforeAll(async () => { t = await startApp(); });
afterAll(() => t.app.close());

const service = async (name: string, kind = 'ON_DEMAND') =>
  (await admin.post('/api/admin/catalog/services').send({ name, kind, durationMin: kind === 'ON_DEMAND' ? null : 45, capacity: kind === 'ON_DEMAND' ? null : 20, active: true }).expect(201)).body.id as string;
const packOf = async (name: string, serviceId: string) => (await admin.post('/api/admin/catalog/packages').send({
  name, base: true, validityDays: 30, visibility: 'PUBLIC', featured: false, active: true, items: [{ serviceId, quantity: null }], prices: { UYU: '900' },
}).expect(201)).body.id as string;
const student = async (name: string, packageId?: string) => {
  const { id } = await t.user(`${name}@mail.test`, 'STUDENT');
  if (packageId) await admin.post(`/api/admin/users/${id}/plans`).send({ packageId, endsOn: '2027-01-15', reason: 'Prueba' }).expect(204);
  return { id, c: await t.login(`${name}@mail.test`) };
};
const newTeacher = async (email: string) => {
  const { id } = await t.user(email, 'TEACHER');
  await t.db.teacher.create({ data: { userId: id, disciplines: ['Yoga'] } });
  return { id, c: await t.login(email) };
};

beforeEach(async () => {
  await t.reset();
  t.at('2026-12-22T12:00:00Z');
  admin = (await t.staff('leandro@fm.test', 'ADMIN')).c;
  library = await service('Biblioteca on-demand');
  pack = await packOf('Solo on-demand', library);
  ({ id: teacherId, c: teacher } = await newTeacher('caro@profes.test'));
});

const FILE = randomBytes(50_000);
const put = (url: string, from: number, part: Buffer) => t.client().put(url).set('content-type', 'application/octet-stream').set('content-range', `bytes ${from}-${from + part.length - 1}/${FILE.length}`).send(part);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const details = { title: 'Yoga suave', description: null, discipline: 'Yoga', difficulty: 'BEGINNER', equipment: 'Colchoneta' };
const start = async (c: Client, area: 'admin' | 'teacher') =>
  (await c.post(`/api/${area}/videos`).send({ fileName: 'yoga_suave.mp4', contentType: 'video/mp4', size: FILE.length }).expect(201)).body as { id: string; upload: { url: string; offset: number } };
const upload = async (c: Client, area: 'admin' | 'teacher') => {
  const { id, upload } = await start(c, area);
  await put(upload.url, 0, FILE).expect(200, { offset: FILE.length });
  await c.post(`/api/${area}/videos/${id}/uploaded`).send({ seconds: 1000, poster: JPEG.toString('base64') }).expect(204);
  return id;
};
const published = async () => {
  const id = await upload(admin, 'admin');
  await admin.post(`/api/admin/videos/${id}/publish`).expect(204);
  return id;
};
const statusOf = async (id: string) => (await t.db.video.findUniqueOrThrow({ where: { id } })).status;
const watch = async (c: Client, id: string) => (await c.get(`/api/library/${id}`).expect(200)).body as LibraryVideoDto;

describe('carga', () => {
  it('sube por partes, se corta, sigue desde donde quedó y se reproduce igual', async () => {
    const { id, upload } = await start(teacher, 'teacher');
    await put(upload.url, 0, FILE.subarray(0, 20_000)).expect(200, { offset: 20_000 });
    // Sin el archivo entero no se da por subido.
    await teacher.post(`/api/teacher/videos/${id}/uploaded`).send({ seconds: 1000, poster: null }).expect(409);
    const again = (await teacher.get(`/api/teacher/videos/${id}/upload`).expect(200)).body;
    expect(again.offset).toBe(20_000);
    await put(again.url, 0, FILE).expect(409);
    await put(again.url, 20_000, FILE.subarray(20_000)).expect(200);
    await teacher.post(`/api/teacher/videos/${id}/uploaded`).send({ seconds: 1000, poster: null }).expect(204);

    const { url } = (await teacher.get(`/api/teacher/videos/${id}/preview`).expect(200)).body;
    const whole = await t.client().get(url).buffer(true).parse(binary).expect(200);
    expect(FILE.equals(whole.body)).toBe(true);
    const part = await t.client().get(url).set('range', 'bytes=100-199').buffer(true).parse(binary).expect(206);
    expect(FILE.subarray(100, 200).equals(part.body)).toBe(true);
  });

  it('rechaza otros formatos, más bytes de los avisados y enlaces de otro uso o vencidos', async () => {
    await teacher.post('/api/teacher/videos').send({ fileName: 'x.html', contentType: 'text/html', size: 10 }).expect(400);
    const { id, upload } = await start(teacher, 'teacher');
    await put(upload.url, 0, Buffer.concat([FILE, FILE])).expect(413);
    await t.client().get(upload.url).expect(403);
    await t.client().get('/api/videos/files/cualquiera').expect(403);
    await teacher.delete(`/api/teacher/videos/${id}`).expect(204);
    const ok = await upload2();
    const { url } = (await teacher.get(`/api/teacher/videos/${ok}/preview`).expect(200)).body;
    t.at('2026-12-22T17:00:00Z');
    await t.client().get(url).expect(403);
  });
  const upload2 = () => upload(teacher, 'teacher');
});

describe('revisión', () => {
  it('el profesor pide publicar, se rechaza con comentario, lo corrige y se publica', async () => {
    const id = await upload(teacher, 'teacher');
    await teacher.put(`/api/teacher/videos/${id}`).send(details).expect(204);
    await teacher.post(`/api/teacher/videos/${id}/submit`).expect(204);
    await teacher.put(`/api/teacher/videos/${id}`).send(details).expect(409);
    expect((await admin.get('/api/admin/dashboard').expect(200)).body.videos).toEqual({ toReview: 1 });

    await admin.post(`/api/admin/videos/${id}/reject`).send({ reason: 'Se corta el audio' }).expect(204);
    expect(t.mailTo('caro@profes.test').text).toContain('Se corta el audio');
    const mine = (await teacher.get('/api/teacher/videos').expect(200)).body as VideosPageDto;
    expect(mine.items[0]).toMatchObject({ status: 'REJECTED', rejection: 'Se corta el audio', title: 'Yoga suave' });

    await teacher.post(`/api/teacher/videos/${id}/submit`).expect(204);
    // Dos personas aprobando a la vez: solo una lo publica.
    const codes = (await Promise.all([1, 2].map(() => admin.post(`/api/admin/videos/${id}/publish`)))).map((r) => r.status).sort();
    expect(codes).toEqual([204, 409]);
    expect(t.mailTo('caro@profes.test').subject).toContain('Publicamos');
    await teacher.delete(`/api/teacher/videos/${id}`).expect(409);
  });

  it('cada profesor ve y toca solo lo suyo, y no puede publicar ni elegir quién lo ve', async () => {
    const id = await upload(teacher, 'teacher');
    const other = (await newTeacher('martin@profes.test')).c;
    expect((await other.get('/api/teacher/videos').expect(200)).body.total).toBe(0);
    for (const r of [other.get(`/api/teacher/videos/${id}/preview`), other.put(`/api/teacher/videos/${id}`).send(details), other.delete(`/api/teacher/videos/${id}`), other.post(`/api/teacher/videos/${id}/submit`)]) await r.expect(404);
    await other.get(`/api/videos/${id}/poster`).expect(404);
    await teacher.post(`/api/admin/videos/${id}/publish`).expect(403);
    await teacher.put(`/api/teacher/videos/${id}`).send({ ...details, serviceIds: [], teacherId: null }).expect(204);
    expect(await t.db.video.findUnique({ where: { id }, include: { services: true } })).toMatchObject({ teacherId, services: [{ id: library }] });
  });

  it('Soporte carga y edita, pero no publica ni borra lo de otros', async () => {
    const support = (await t.staff('ayuda@fm.test', 'SUPPORT')).c;
    const mine = await upload(support, 'admin');
    await support.post(`/api/admin/videos/${mine}/publish`).expect(403);
    await support.delete(`/api/admin/videos/${await upload(admin, 'admin')}`).expect(403);
    await support.delete(`/api/admin/videos/${mine}`).expect(204);
  });

  it('con varias bibliotecas, no se publica hasta elegir una', async () => {
    const premium = await service('Premium');
    const id = await upload(admin, 'admin');
    await admin.post(`/api/admin/videos/${id}/publish`).expect(400);
    const live = await service('En vivo', 'GROUP_LIVE');
    await admin.put(`/api/admin/videos/${id}`).send({ ...details, teacherId, serviceIds: [live] }).expect(400);
    await admin.put(`/api/admin/videos/${id}`).send({ ...details, teacherId, serviceIds: [premium] }).expect(204);
    await admin.post(`/api/admin/videos/${id}/publish`).expect(204);
    await admin.put(`/api/admin/videos/${id}`).send({ ...details, teacherId, serviceIds: [] }).expect(400);

    const [basic, vip] = [await student('ana', pack), await student('eva', await packOf('Premium', premium))];
    expect((await basic.c.get('/api/library').expect(200)).body).toEqual({ included: true, items: [], programs: [] });
    await basic.c.get(`/api/library/${id}`).expect(403);
    expect((await watch(vip.c, id)).teacher).toBe('caro@profes.test');
  });
});

describe('biblioteca', () => {
  it('la ve quien la tiene en su plan, y solo lo publicado', async () => {
    const id = await published();
    const draft = await upload(admin, 'admin');
    const [ana, sin] = [await student('ana', pack), await student('leo')];
    expect(((await ana.c.get('/api/library').expect(200)).body as LibraryDto).items.map((v) => v.id)).toEqual([id]);
    await ana.c.get(`/api/library/${draft}`).expect(404);
    await ana.c.get(`/api/videos/${draft}/poster`).expect(404);
    expect(JPEG.equals((await ana.c.get(`/api/videos/${id}/poster`).buffer(true).parse(binary).expect(200)).body)).toBe(true);
    const v = await watch(ana.c, id);
    await t.client().get(v.playback.url).expect(200);

    expect((await sin.c.get('/api/library').expect(200)).body).toEqual({ included: false, items: [], programs: [] });
    for (const path of [`library/${id}`, `videos/${id}/poster`]) await sin.c.get(`/api/${path}`).expect(403);
    await t.client().get(`/api/library/${id}`).expect(401);
    await ana.c.get('/api/admin/videos').expect(403);
  });

  it('la ve quien la recibe de su empresa, hasta que lo dan de baja', async () => {
    const id = await published();
    const company = await t.company(admin, 5);
    await admin.post(`/api/admin/companies/${company.id}/plan`).send({ packageId: pack, reason: 'Prueba' }).expect(200);
    await company.c.post('/api/company/users').send({ email: 'ines@mail.test' }).expect(201);
    await t.activate('ines@mail.test');
    const ines = await t.login('ines@mail.test');
    await watch(ines, id);
    await t.db.assignment.updateMany({ data: { endedAt: new Date() } });
    await ines.put(`/api/library/${id}/progress`).send({ position: 10 }).expect(403);
  });

  it('retoma donde quedó, se completa al llegar al final y guarda favoritos', async () => {
    const id = await published();
    const { c } = await student('ana', pack);
    expect((await c.put(`/api/library/${id}/progress`).send({ position: 400 }).expect(200)).body).toEqual({ completed: false });
    expect(await watch(c, id)).toMatchObject({ position: 400, completed: false });
    expect((await c.put(`/api/library/${id}/progress`).send({ position: 900 }).expect(200)).body).toEqual({ completed: true });
    // Volver a verlo no le quita la marca.
    await c.put(`/api/library/${id}/progress`).send({ position: 30 }).expect(200);
    await c.put(`/api/library/${id}/favorite`).send({ on: true }).expect(204);
    expect(await watch(c, id)).toMatchObject({ position: 30, completed: true, favorite: true });
    await c.put(`/api/library/${id}/completed`).send({ on: false }).expect(204);
    expect(await watch(c, id)).toMatchObject({ completed: false, favorite: true });
    expect((await admin.get('/api/admin/videos').expect(200)).body.items[0].viewers).toBe(1);
  });

  it('al cancelar el plan o retirar el video se corta aunque esté abierto', async () => {
    const id = await published();
    const [ana, eva] = [await student('ana', pack), await student('eva', pack)];
    await watch(ana.c, id);
    await t.db.plan.updateMany({ where: { userId: ana.id }, data: { endedAt: new Date() } });
    await ana.c.put(`/api/library/${id}/progress`).send({ position: 10 }).expect(403);

    await admin.delete(`/api/admin/videos/${id}`).expect(409);
    await admin.post(`/api/admin/videos/${id}/archive`).send({ reason: 'Se vuelve a grabar' }).expect(204);
    await eva.c.put(`/api/library/${id}/progress`).send({ position: 10 }).expect(404);
    expect(await statusOf(id)).toBe('ARCHIVED');
    await admin.delete(`/api/admin/videos/${id}`).expect(204);
  });
});

it('en producción queda apagado hasta tener un proveedor', async () => {
  const prod = await startApp({ NODE_ENV: 'production' });
  try {
    await t.user('ana@mail.test', 'STUDENT');
    const c = prod.client();
    await c.post('/api/auth/login').send({ email: 'ana@mail.test', password: 'clave-de-prueba-1' }).expect(200);
    expect((await c.get('/api/auth/me').expect(200)).body.videos).toBe(false);
    await c.get('/api/library').expect(503);
  } finally {
    await prod.app.close();
  }
});

function binary(res: NodeJS.ReadableStream, done: (e: Error | null, b: Buffer) => void) {
  const parts: Buffer[] = [];
  res.on('data', (p: Buffer) => parts.push(p)).on('end', () => done(null, Buffer.concat(parts)));
}
