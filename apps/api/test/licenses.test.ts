import type { CompanyUsersDto } from '@fm/domain';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './helpers.js';

let t: TestApp;
let admin: ReturnType<TestApp['client']>;
type Company = Awaited<ReturnType<TestApp['company']>>;

beforeAll(async () => { t = await startApp(); });
afterAll(() => t.app.close());
beforeEach(async () => {
  await t.reset();
  t.at('2026-12-16T12:00:00Z');
  admin = (await t.staff('leandro@fm.test', 'ADMIN')).c;
});

const view = async (c: Company): Promise<CompanyUsersDto> => (await c.c.get('/api/company/users').expect(200)).body;
const add = (c: Company, email: string) => c.c.post('/api/company/users').send({ email });
const fill = async (c: Company, n: number, from = 0) => {
  const csv = Array.from({ length: n }, (_, i) => `p${from + i}@empresa.test`).join('\n');
  expect((await c.c.post('/api/company/users/import').send({ csv }).expect(200)).body.added).toHaveLength(n);
};
const remove = async (c: Company, email: string) => {
  const m = (await view(c)).members.find((x) => x.email === email)!;
  return (await c.c.delete(`/api/company/users/${m.assignmentId}`).expect(200)).body;
};

describe('casos del handoff, 20 licencias', () => {
  it('con 19 activos se permite el alta; con 20 se bloquea', async () => {
    const c = await t.company(admin, 20);
    await fill(c, 19);
    await add(c, 'ultimo@empresa.test').expect(201);
    expect((await view(c)).summary).toMatchObject({ used: 20, contracted: 20, changesUsed: 0, changesAllowed: 10 });
    const r = await add(c, 'extra@empresa.test').expect(409);
    expect(r.body).toMatchObject({ code: 'NO_LICENSES', message: expect.stringContaining('contratá más') });
  });

  it('la primera baja corta el acceso al instante, libera la licencia y bloquea el mail', async () => {
    const c = await t.company(admin, 20);
    await fill(c, 20);
    await t.activate('p0@empresa.test');
    const employee = await t.login('p0@empresa.test');
    expect((await employee.get('/api/auth/me').expect(200)).body.access).toMatchObject({ active: true, planName: 'Ilimitado' });

    expect(await remove(c, 'p0@empresa.test')).toEqual({ licenseHeldUntil: null, blockedUntil: '2027-01-01T03:00:00.000Z' });
    await employee.get('/api/auth/me').expect(401);
    // Puede volver a entrar a su cuenta, pero ya sin plan.
    const again = await t.login('p0@empresa.test');
    expect((await again.get('/api/auth/me')).body.access.active).toBe(false);

    expect((await view(c)).summary).toMatchObject({ used: 19, available: 1, changesUsed: 1 });
    const r = await add(c, 'P0@empresa.test ').expect(409);
    expect(r.body).toMatchObject({ code: 'BLOCKED', message: expect.stringContaining('01/01/2027') });
    expect((await view(c)).blocked).toEqual([{ email: 'p0@empresa.test', until: '2027-01-01T03:00:00.000Z' }]);
    await add(c, 'reemplazo@empresa.test').expect(201);
  });

  it('baja 10 reasignable, baja 11 retenida, y el mes siguiente libera todo', async () => {
    const c = await t.company(admin, 20);
    await fill(c, 20);
    for (let i = 0; i < 9; i++) await remove(c, `p${i}@empresa.test`);
    expect((await remove(c, 'p9@empresa.test')).licenseHeldUntil).toBeNull();
    expect((await view(c)).summary).toMatchObject({ changesUsed: 10, available: 10, held: 0 });
    expect((await remove(c, 'p10@empresa.test')).licenseHeldUntil).toBe('2027-01-01T03:00:00.000Z');
    expect((await view(c)).summary).toMatchObject({ changesUsed: 11, available: 10, held: 1, used: 9 });

    await fill(c, 10, 100);
    expect((await add(c, 'extra@empresa.test').expect(409)).body.message).toContain('retenidas');

    t.at('2027-01-01T02:59:59Z'); // todavía es 31/12 en Montevideo
    await add(c, 'extra@empresa.test').expect(409);
    t.at('2027-01-01T03:00:00Z');
    expect(await view(c)).toMatchObject({ summary: { changesUsed: 0, held: 0, available: 1 }, blocked: [] });
    await add(c, 'p0@empresa.test').expect(201);
  });

  it('el llenado inicial no cuenta; 5 licencias = 2 cambios; 1 licencia = 1 cambio', async () => {
    const c20 = await t.company(admin, 20);
    await fill(c20, 20);
    expect((await view(c20)).summary.changesUsed).toBe(0);
    expect((await view(await t.company(admin, 5))).summary.changesAllowed).toBe(2);
    expect((await view(await t.company(admin, 1))).summary.changesAllowed).toBe(1);
  });
});

describe('casos que el handoff no cubre', () => {
  it('dos altas simultáneas no pueden tomar la última licencia', async () => {
    const c = await t.company(admin, 3);
    const codes = await Promise.all(Array.from({ length: 8 }, (_, i) => add(c, `s${i}@empresa.test`).then((r) => r.status)));
    expect(codes.filter((s) => s === 201)).toHaveLength(3);
    expect((await view(c)).summary.used).toBe(3);
  });

  it('dos empresas no pueden habilitar a la misma persona a la vez, y no se revela cuál la tiene', async () => {
    const [a, b] = [await t.company(admin, 2), await t.company(admin, 2)];
    await t.user('compartido@mail.test', 'STUDENT');
    const rs = await Promise.all([add(a, 'compartido@mail.test'), add(b, 'compartido@mail.test')]);
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(rs.find((r) => r.status === 409)!.body).toMatchObject({ code: 'OTHER_COMPANY', message: expect.not.stringMatching(/Empresa \d/) });
  });

  it('bajas simultáneas de la misma persona cuentan una sola vez', async () => {
    const c = await t.company(admin, 4);
    await add(c, 'uno@empresa.test');
    const { assignmentId } = (await view(c)).members[0]!;
    const rs = await Promise.all([1, 2, 3].map(() => c.c.delete(`/api/company/users/${assignmentId}`)));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 404, 404]);
    expect((await view(c)).summary.changesUsed).toBe(1);
  });

  it('ampliar licencias sube el tope; reducirlas se rechaza; queda auditado con motivo', async () => {
    const c = await t.company(admin, 20);
    const { body } = await admin.post(`/api/admin/companies/${c.id}/licenses`).send({ total: 30, reason: 'Crecieron' }).expect(200);
    expect(body.summary).toMatchObject({ contracted: 30, changesAllowed: 15 });
    await admin.post(`/api/admin/companies/${c.id}/licenses`).send({ total: 10, reason: 'x' }).expect(400);
    const log = (await admin.get('/api/admin/audit?q=licenses_expanded').expect(200)).body.items;
    expect(log).toEqual([expect.objectContaining({ actor: 'leandro@fm.test', reason: 'Crecieron', before: { licenses: 20 }, after: { licenses: 30 } })]);
  });

  it('con el contrato vencido no hay altas ni acceso', async () => {
    const c = await t.company(admin, 2, { endsOn: '2026-12-16', autoRenew: false });
    await add(c, 'hoy@empresa.test').expect(201);
    await t.activate('hoy@empresa.test');
    const employee = await t.login('hoy@empresa.test');
    expect((await employee.get('/api/auth/me')).body.access.active).toBe(true);
    t.at('2026-12-17T12:00:00Z');
    expect((await employee.get('/api/auth/me')).body.access.active).toBe(false);
    expect((await add(c, 'tarde@empresa.test').expect(409)).body.code).toBe('CONTRACT_EXPIRED');
  });

  it('una empresa no puede tocar usuarios de otra', async () => {
    const [a, b] = [await t.company(admin, 2), await t.company(admin, 2)];
    await add(a, 'ana@a.test');
    const { assignmentId } = (await view(a)).members[0]!;
    await b.c.delete(`/api/company/users/${assignmentId}`).expect(404);
    await b.c.post(`/api/company/users/${assignmentId}/resend`).expect(404);
    expect((await view(b)).members).toEqual([]);
  });

  it('el CSV informa qué entró y qué no', async () => {
    const c = await t.company(admin, 2);
    const { body } = await c.c.post('/api/company/users/import').send({ csv: 'Mail\na@x.test\nroto@\nb@x.test\nc@x.test' }).expect(200);
    expect(body.added).toEqual(['a@x.test', 'b@x.test']);
    expect(body.rejected.map((r: { email: string }) => r.email)).toEqual(['roto@', 'c@x.test']);
  });

  it('reenviar invalida el enlace anterior, y la baja invalida la invitación', async () => {
    const c = await t.company(admin, 2);
    await add(c, 'ana@x.test');
    const first = t.tokenFor('ana@x.test');
    const { assignmentId } = (await view(c)).members[0]!;
    await c.c.post(`/api/company/users/${assignmentId}/resend`).expect(200);
    const second = t.tokenFor('ana@x.test');
    await t.client().post('/api/auth/invite-info').send({ token: first }).expect(400);
    await t.client().post('/api/auth/invite-info').send({ token: second }).expect(200);
    await remove(c, 'ana@x.test');
    await t.client().post('/api/auth/invite-info').send({ token: second }).expect(400);
  });
});

describe('configuración', () => {
  it('opcional: sacar a quien nunca entró no gasta un cambio', async () => {
    const alt = await startApp({ LICENSE_COUNT_NEVER_SIGNED_IN: false });
    alt.at('2026-12-16T12:00:00Z');
    const c = await alt.company(admin2(await alt.staff('otro@fm.test', 'ADMIN')), 2);
    await add(c, 'mal.escrito@x.test').expect(201);
    expect(await remove(c, 'mal.escrito@x.test')).toEqual({ licenseHeldUntil: null, blockedUntil: null });
    expect((await view(c)).summary.changesUsed).toBe(0);
    await alt.app.close();
  });
  const admin2 = (s: Awaited<ReturnType<TestApp['staff']>>) => s.c;
});
