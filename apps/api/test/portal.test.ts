import type { PackageDto, TeamDto, UserDetailDto, UsersPageDto } from '@fm/domain';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './helpers.js';

let t: TestApp;
let admin: ReturnType<TestApp['client']>;
const STAFF = 'leandro@fm.test';

beforeAll(async () => { t = await startApp(); });
afterAll(() => t.app.close());
beforeEach(async () => {
  await t.reset();
  t.at('2026-12-16T12:00:00Z');
  admin = (await t.staff(STAFF, 'ADMIN')).c;
});

const reason = 'Motivo de prueba';
const service = async (name: string, extra: object = {}) =>
  (await admin.post('/api/admin/catalog/services').send({ name, kind: 'GROUP_LIVE', durationMin: 45, capacity: 30, active: true, ...extra }).expect(201)).body.id as string;
const pack = (items: object[], extra: object = {}) => ({
  name: '8 clases', base: true, validityDays: 30, visibility: 'PUBLIC', featured: false, active: true, items, prices: { UYU: '1800' }, ...extra,
});
const create = async (items: object[], extra: object = {}) => (await admin.post('/api/admin/catalog/packages').send(pack(items, extra)).expect(201)).body.id as string;
const packages = async (): Promise<PackageDto[]> => (await admin.get('/api/admin/catalog/packages').expect(200)).body;
const detail = async (id: string): Promise<UserDetailDto> => (await admin.get(`/api/admin/users/${id}`).expect(200)).body;
const list = async (query = ''): Promise<UsersPageDto> => (await admin.get(`/api/admin/users?${query}`).expect(200)).body;
const payment = (userId: string, packageId: string, extra: object = {}) =>
  admin.post('/api/admin/payments').send({ id: randomUUID(), userId, packageId, amount: '1800', currency: 'UYU', method: 'TRANSFER', paidOn: '2026-12-16', ...extra });
const dates = (u: UserDetailDto) => u.plans.map((p) => [p.state, p.startsOn, p.endsOn]);

describe('pago manual y planes', () => {
  it('Leandro arma un paquete, registra una transferencia y la persona queda habilitada con sus créditos', async () => {
    const live = await service('Clase en vivo');
    const library = await service('Biblioteca', { kind: 'ON_DEMAND', durationMin: null, capacity: null });
    const p = await create([{ serviceId: live, quantity: 8 }, { serviceId: library, quantity: 5 }]);
    const { body } = await admin.post('/api/admin/users').send({ email: 'ana@mail.test', name: 'Ana' }).expect(201);
    await t.activate('ana@mail.test');
    expect((await list()).items[0]).toMatchObject({ situation: 'NO_PLAN', planName: null });

    await payment(body.id, p, { reference: 'TRX 123' }).expect(204);
    const u = await detail(body.id);
    expect(u).toMatchObject({ situation: 'ACTIVE', planName: '8 clases', endsOn: '2027-01-14' });
    // La biblioteca se da por vigencia, aunque se haya mandado una cantidad.
    expect(u.plans[0]!.items.map((i) => [i.name, i.balance])).toEqual(expect.arrayContaining([['Clase en vivo', 8], ['Biblioteca', null]]));

    const me = (await (await t.login('ana@mail.test')).get('/api/auth/me').expect(200)).body;
    expect(me).toMatchObject({ access: { active: true, planName: '8 clases' }, plans: [{ state: 'ACTIVE' }] });

    const pays = (await admin.get('/api/admin/payments').expect(200)).body;
    expect(pays).toMatchObject({ total: 1, totals: [{ currency: 'UYU', method: 'TRANSFER', amount: '1800.00' }], items: [{ status: 'APPROVED', reference: 'TRX 123' }] });
    expect((await packages())[0]!.stats).toEqual({ active: 1, soldThisMonth: 1, canceledThisMonth: 0 });
  });

  it('el mismo pago enviado dos veces se registra una sola vez, incluso a la vez', async () => {
    const p = await create([{ serviceId: await service('Clase'), quantity: 8 }]);
    const u = await t.user('ana@mail.test', 'STUDENT');
    const id = randomUUID();
    const codes = (await Promise.all([1, 2, 3].map(() => payment(u.id, p, { id })))).map((r) => r.status).sort();
    expect(codes).toEqual([204, 409, 409]);
    expect((await detail(u.id)).plans).toHaveLength(1);
  });

  it('renovar antes de tiempo arranca al día siguiente; reemplazar corta el actual', async () => {
    const p = await create([{ serviceId: await service('Clase'), quantity: 8 }]);
    const u = await t.user('ana@mail.test', 'STUDENT');
    await payment(u.id, p).expect(204);
    await payment(u.id, p).expect(204);
    expect(dates(await detail(u.id))).toEqual([['UPCOMING', '2027-01-15', '2027-02-13'], ['ACTIVE', '2026-12-16', '2027-01-14']]);
    await payment(u.id, p, { replace: true }).expect(204);
    const after = await detail(u.id);
    expect(after.plans.filter((x) => x.state === 'CANCELED')).toHaveLength(2);
    expect(dates(after).filter((x) => x[0] === 'ACTIVE')).toEqual([['ACTIVE', '2026-12-16', '2027-01-14']]);
  });

  it('dos pagos simultáneos no dejan dos planes base superpuestos', async () => {
    const p = await create([{ serviceId: await service('Clase'), quantity: 8 }]);
    const u = await t.user('ana@mail.test', 'STUDENT');
    await Promise.all([payment(u.id, p).expect(204), payment(u.id, p).expect(204)]);
    expect(dates(await detail(u.id)).map((x) => x[1])).toEqual(['2027-01-15', '2026-12-16']);
  });

  it('el plan vence por fecha y la persona pasa a Vencido', async () => {
    const p = await create([{ serviceId: await service('Clase'), quantity: 8 }]);
    const u = await t.user('ana@mail.test', 'STUDENT');
    await payment(u.id, p).expect(204);
    t.at('2027-01-10T12:00:00Z');
    expect((await list('expiring=1')).total).toBe(1);
    t.at('2027-01-15T02:30:00Z'); // Todavía 14 de enero en Montevideo.
    expect((await list()).items[0]!.situation).toBe('ACTIVE');
    t.at('2027-01-15T03:30:00Z');
    expect(await list('situation=EXPIRED')).toMatchObject({ total: 1, counts: { ACTIVE: 0, EXPIRED: 1 }, items: [{ situation: 'EXPIRED', planName: '8 clases' }] });
  });

  it('anular un pago cancela su plan y lo saca de los totales, una sola vez', async () => {
    const p = await create([{ serviceId: await service('Clase'), quantity: 8 }]);
    const u = await t.user('ana@mail.test', 'STUDENT');
    await payment(u.id, p).expect(204);
    const { id } = (await admin.get('/api/admin/payments')).body.items[0];
    await admin.post(`/api/admin/payments/${id}/void`).send({}).expect(400);
    await admin.post(`/api/admin/payments/${id}/void`).send({ reason }).expect(204);
    await admin.post(`/api/admin/payments/${id}/void`).send({ reason }).expect(409);
    expect((await admin.get('/api/admin/payments')).body).toMatchObject({ totals: [], items: [{ status: 'VOIDED' }] });
    expect((await detail(u.id)).plans[0]!.state).toBe('CANCELED');
  });

  it('rechaza pagos futuros, a cuentas suspendidas o de paquetes inactivos', async () => {
    const items = [{ serviceId: await service('Clase'), quantity: 8 }];
    const p = await create(items);
    const u = await t.user('ana@mail.test', 'STUDENT');
    expect((await payment(u.id, p, { paidOn: '2026-12-17' }).expect(400)).body.fields.paidOn).toBeTruthy();
    const { prices: _, ...off } = pack(items, { active: false });
    await admin.put(`/api/admin/catalog/packages/${p}`).send(off).expect(200);
    expect((await payment(u.id, p).expect(409)).body.code).toBe('PACKAGE_INACTIVE');
    await admin.post(`/api/admin/users/${u.id}/status`).send({ action: 'SUSPEND', reason }).expect(204);
    expect((await payment(u.id, p).expect(409)).body.code).toBe('ACCOUNT_DISABLED');
  });

  it('con plan de empresa no se vende otro plan, pero sí un extra', async () => {
    const items = [{ serviceId: await service('Clase'), quantity: 1 }];
    const base = await create(items);
    const c = await t.company(admin, 5);
    const exclusive = await create(items, { name: 'Extra', base: false, visibility: 'COMPANY', companyId: c.id });
    await c.c.post('/api/company/users').send({ email: 'ana@empresa.test' }).expect(201);
    const { items: [u] } = await list('q=ana');
    expect((await payment(u!.id, base).expect(409)).body.code).toBe('COMPANY_PLAN');
    await payment(u!.id, exclusive).expect(204);
    const other = await t.user('otra@mail.test', 'STUDENT');
    expect((await payment(other.id, exclusive).expect(409)).body.code).toBe('OTHER_COMPANY');
  });
});

describe('cortesías y créditos', () => {
  it('cortesía con vencimiento, extensión y cancelación, siempre con motivo', async () => {
    const p = await create([{ serviceId: await service('Clase'), quantity: 2 }]);
    const u = await t.user('ana@mail.test', 'STUDENT');
    const url = `/api/admin/users/${u.id}/plans`;
    await admin.post(url).send({ packageId: p, endsOn: '2026-12-20' }).expect(400);
    await admin.post(url).send({ packageId: p, endsOn: '2026-12-20', reason }).expect(204);
    expect((await admin.post(url).send({ packageId: p, endsOn: '2026-12-19', reason }).expect(400)).body.fields.endsOn).toContain('21/12/2026');
    const plan = (await detail(u.id)).plans[0]!;
    expect(plan).toMatchObject({ source: 'COURTESY', endsOn: '2026-12-20' });
    await admin.post(`${url}/${plan.id}/extend`).send({ endsOn: '2026-12-20', reason }).expect(400);
    await admin.post(`${url}/${plan.id}/extend`).send({ endsOn: '2026-12-31', reason }).expect(204);
    await admin.post(url).send({ packageId: p, endsOn: '2027-01-31', reason }).expect(204);
    expect((await admin.post(`${url}/${plan.id}/extend`).send({ endsOn: '2027-01-01', reason }).expect(400)).body.fields.endsOn).toContain('Se superpone');
    await admin.post(`${url}/${plan.id}/cancel`).send({ reason }).expect(204);
    expect(dates(await detail(u.id))).toEqual([['UPCOMING', '2027-01-01', '2027-01-31'], ['CANCELED', '2026-12-16', '2026-12-31']]);
  });

  it('los créditos no bajan de cero, ni con dos ajustes a la vez, y el historial no se edita', async () => {
    const s = await service('Clase');
    const p = await create([{ serviceId: s, quantity: 3 }]);
    const u = await t.user('ana@mail.test', 'STUDENT');
    const adjust = (delta: number) => admin.post(`/api/admin/users/${u.id}/credits`).send({ serviceId: s, delta, reason });
    expect((await adjust(1).expect(409)).body.code).toBe('NO_PLAN');
    await payment(u.id, p).expect(204);
    expect((await Promise.all([adjust(-2), adjust(-2)])).map((r) => r.status).sort()).toEqual([204, 409]);
    await adjust(4).expect(204);
    const d = await detail(u.id);
    expect(d.plans[0]!.items[0]!.balance).toBe(5);
    expect(d.credits.map((c) => c.delta)).toEqual([4, -2, 3]);
    await expect(t.db.creditMove.updateMany({ data: { delta: 99 } })).rejects.toThrow();
  });

  it('editar el paquete o su precio no cambia lo ya vendido', async () => {
    const s = await service('Clase');
    const p = await create([{ serviceId: s, quantity: 8 }]);
    const u = await t.user('ana@mail.test', 'STUDENT');
    await payment(u.id, p).expect(204);
    const { prices: _, ...edited } = pack([{ serviceId: s, quantity: 4 }], { name: '4 clases' });
    await admin.put(`/api/admin/catalog/packages/${p}`).send(edited).expect(200);
    await admin.post(`/api/admin/catalog/packages/${p}/prices`).send({ currency: 'UYU', amount: '2500.50', validFrom: '2027-01-01' }).expect(204);
    expect((await detail(u.id)).plans[0]).toMatchObject({ name: '8 clases', items: [{ balance: 8 }] });
    expect((await packages())[0]).toMatchObject({ prices: [{ amount: '1800.00' }], upcomingPrices: [{ amount: '2500.50', validFrom: '2027-01-01' }] });
    t.at('2027-01-01T12:00:00Z');
    expect((await packages())[0]).toMatchObject({ prices: [{ amount: '2500.50' }], upcomingPrices: [] });
    expect((await admin.get('/api/admin/payments')).body.items[0].amount).toBe('1800.00');
  });

  it('no deja desactivar un servicio que está en un paquete activo ni publicar sin precio', async () => {
    const s = await service('Clase');
    expect((await admin.post('/api/admin/catalog/packages').send(pack([{ serviceId: s, quantity: 1 }], { prices: {} })).expect(400)).body.fields['prices.UYU']).toBeTruthy();
    await create([{ serviceId: s, quantity: 1 }]);
    const off = { name: 'Clase', kind: 'GROUP_LIVE', durationMin: 45, capacity: 30, active: false };
    expect((await admin.put(`/api/admin/catalog/services/${s}`).send(off).expect(409)).body.message).toContain('8 clases');
    expect((await admin.post('/api/admin/catalog/services').send({ ...off, active: true }).expect(409)).body.code).toBe('DUPLICATE');
  });
});

describe('estado de los usuarios', () => {
  it('suspender corta la sesión y una empresa no puede levantar la suspensión', async () => {
    const u = await t.user('ana@mail.test', 'STUDENT');
    const ana = await t.login('ana@mail.test');
    const status = (action: string, why?: string) => admin.post(`/api/admin/users/${u.id}/status`).send({ action, reason: why });
    await status('SUSPEND').expect(400);
    await status('SUSPEND', reason).expect(204);
    await ana.get('/api/auth/me').expect(401);
    const c = await t.company(admin, 5);
    expect((await c.c.post('/api/company/users').send({ email: 'ana@mail.test' }).expect(409)).body.code).toBe('ACCOUNT_DISABLED');
    await status('ENABLE', reason).expect(204);
    await t.login('ana@mail.test');
    const log = (await admin.get('/api/admin/audit?entity=User')).body.items.filter((a: { action: string }) => a.action === 'user.status_changed');
    expect(log).toMatchObject([{ after: { status: 'ENABLED' }, reason }, { before: { status: 'ENABLED' }, after: { status: 'SUSPENDED' }, reason }]);
  });

  it('dar de baja una invitación la anula; habilitarla manda una nueva sin dar el mail por verificado', async () => {
    const { body } = await admin.post('/api/admin/users').send({ email: 'ana@mail.test' }).expect(201);
    const token = t.tokenFor('ana@mail.test');
    await admin.post(`/api/admin/users/${body.id}/status`).send({ action: 'DISABLE', reason }).expect(204);
    await t.client().post('/api/auth/activate').send({ token, name: 'Ana', password: 'clave-de-prueba-1', terms: true, fitness: true }).expect(400);
    await admin.post(`/api/admin/users/${body.id}/status`).send({ action: 'ENABLE', reason }).expect(204);
    expect((await detail(body.id)).status).toBe('INVITED');
    await t.activate('ana@mail.test');
  });

  it('las acciones en lote informan a quién no pudieron aplicarse', async () => {
    const a = await t.user('a@mail.test', 'STUDENT');
    const b = await t.user('b@mail.test', 'STUDENT', 'SUPPORT');
    const r = await admin.post('/api/admin/users/bulk').send({ action: 'SUSPEND', ids: [a.id, b.id], reason }).expect(200);
    expect(r.body).toMatchObject({ done: 1, rejected: [{ email: 'b@mail.test' }] });
  });

  it('exporta sin dejar pasar fórmulas', async () => {
    await admin.post('/api/admin/users').send({ email: 'ana@mail.test', name: '=HYPERLINK("http://x")' }).expect(201);
    const r = await admin.get('/api/admin/users/export.csv').expect(200);
    expect(r.headers['content-type']).toContain('text/csv');
    expect(r.text).toContain('"\'=HYPERLINK(""http://x"")";ana@mail.test');
  });
});

describe('contactos', () => {
  const contact = (extra: object = {}) => admin.post('/api/admin/contacts').send({ name: 'Romina', source: 'INSTAGRAM', phone: '099 123 456', ...extra });

  it('detecta duplicados por teléfono aunque cambie el formato, y deja guardar igual', async () => {
    await contact().expect(201);
    expect((await contact({ name: 'Otra', phone: '+598 99 123 456' }).expect(409)).body).toMatchObject({ code: 'DUPLICATE', id: expect.any(String) });
    await contact({ name: 'Otra', phone: '+598 99 123 456', force: true }).expect(201);
  });

  it('se convierte en usuario conservando sus notas, y después no se mueve', async () => {
    const { body: c } = await contact().expect(201);
    expect((await admin.post(`/api/admin/contacts/${c.id}/convert`).expect(409)).body.code).toBe('EMAIL_REQUIRED');
    await admin.put(`/api/admin/contacts/${c.id}`).send({ name: 'Romina', source: 'INSTAGRAM', email: 'romi@mail.test' }).expect(204);
    await admin.post(`/api/admin/contacts/${c.id}/notes`).send({ kind: 'CALL', body: 'Le interesa yoga' }).expect(204);
    const { body } = await admin.post(`/api/admin/contacts/${c.id}/convert`).expect(200);
    expect(await detail(body.userId)).toMatchObject({ name: 'Romina', status: 'INVITED', notes: [{ kind: 'CALL', body: 'Le interesa yoga' }] });
    expect(t.mailTo('romi@mail.test').link!.url).toContain('/activar#');
    await admin.post(`/api/admin/contacts/${c.id}/stage`).send({ stage: 'NEW' }).expect(409);
  });

  it('perder un contacto pide motivo, y una empresa se convierte al crear su cuenta', async () => {
    const { body: c } = await contact({ isCompany: true }).expect(201);
    await admin.post(`/api/admin/contacts/${c.id}/stage`).send({ stage: 'LOST' }).expect(400);
    const company = await t.company(admin, 5, { contactId: c.id });
    expect((await admin.get(`/api/admin/contacts/${c.id}`)).body).toMatchObject({ stage: 'CUSTOMER', companyId: company.id });
  });

  it('al importar usuarios conserva nombre y teléfono, y avisa las filas sin mail', async () => {
    const csv = 'Mail;Nombre;Teléfono\nnuria@mail.test;"Núñez; Nuria";099 111 222\nno-es-mail;X;\n';
    const { body } = await admin.post('/api/admin/users/import').send({ csv }).expect(200);
    expect(body.added).toEqual(['nuria@mail.test']);
    expect(body.rejected).toHaveLength(1);
    const page = (await admin.get('/api/admin/users?q=nuria').expect(200)).body as UsersPageDto;
    const user = (await admin.get(`/api/admin/users/${page.items[0]!.id}`).expect(200)).body as UserDetailDto;
    expect(user).toMatchObject({ name: 'Núñez; Nuria', phone: '099 111 222' });
  });

  it('importa un CSV de Excel en español', async () => {
    const csv = '﻿Nombre;Teléfono;Mail;Origen\r\n"Pérez; Ana";099111222;ANA@mail.test;WhatsApp\r\nBruno;;no-es-mail;\r\n;099;;\r\nCarla;+598 99 111 222;;Evento';
    const { body } = await admin.post('/api/admin/contacts/import').send({ csv }).expect(200);
    expect(body).toMatchObject({ added: 1, rejected: [{ line: 3 }, { line: 4 }, { line: 5 }] });
    expect((await admin.get('/api/admin/contacts')).body.items).toMatchObject([{ name: 'Pérez; Ana', email: 'ana@mail.test', source: 'WHATSAPP' }]);
  });
});

describe('equipo y permisos', () => {
  it('Soporte trabaja con usuarios y contactos, pero no regala planes ni ve pagos ni el equipo', async () => {
    const s = (await t.staff('soporte@fm.test', 'SUPPORT')).c;
    const u = await t.user('ana@mail.test', 'STUDENT');
    await s.get('/api/admin/users').expect(200);
    await s.get('/api/admin/catalog/packages').expect(200);
    await s.post('/api/admin/contacts').send({ name: 'X', source: 'WEB' }).expect(201);
    await s.post('/api/admin/catalog/services').send({}).expect(403);
    await s.post(`/api/admin/users/${u.id}/plans`).send({}).expect(403);
    await s.post(`/api/admin/users/${u.id}/credits`).send({}).expect(403);
    await s.get('/api/admin/payments').expect(403);
    await s.get('/api/admin/team').expect(403);
    expect((await s.get('/api/admin/dashboard').expect(200)).body).toMatchObject({ income: null, users: { active: 0 }, contacts: { fresh: 1 } });

    // Un permiso nuevo se aplica al instante; ni con todos los permisos entra a Equipo.
    const before = ((await admin.get('/api/admin/team').expect(200)).body as TeamDto).support;
    await admin.put('/api/admin/team/permissions').send({ PAYMENTS: 'VIEW', SETTINGS: 'APPROVE' }).expect(204);
    await s.get('/api/admin/payments').expect(200);
    await s.post('/api/admin/team').send({ email: 'soporte@fm.test', role: 'ADMIN' }).expect(403);
    await admin.put('/api/admin/team/permissions').send(before).expect(204);
    await s.get('/api/admin/payments').expect(403);
  });

  it('un alumno no entra al portal', async () => {
    await t.user('ana@mail.test', 'STUDENT');
    const ana = await t.login('ana@mail.test');
    for (const path of ['users', 'payments', 'contacts', 'catalog/packages', 'team', 'dashboard']) await ana.get(`/api/admin/${path}`).expect(403);
  });

  it('invita, cambia el rol y saca del equipo, sin poder quedarse sin administradores', async () => {
    await admin.post('/api/admin/team').send({ email: 'sol@fm.test', role: 'ADMIN' }).expect(200);
    await t.activate('sol@fm.test');
    const sol = await t.login('sol@fm.test');
    expect((await sol.get('/api/auth/me')).body.mfa).toBe('setup');
    const { members } = (await admin.get('/api/admin/team')).body as TeamDto;
    const id = (email: string) => members.find((m) => m.email === email)!.id;
    expect((await admin.delete(`/api/admin/team/${id(STAFF)}`).send({ reason }).expect(409)).body.code).toBe('SELF');
    await admin.put(`/api/admin/team/${id('sol@fm.test')}/role`).send({ role: 'SUPPORT', reason }).expect(204);
    await admin.delete(`/api/admin/team/${id('sol@fm.test')}`).send({ reason }).expect(204);
    await sol.get('/api/auth/me').expect(401);
    expect(((await admin.get('/api/admin/team')).body as TeamDto).members).toHaveLength(1);
  });

  it('dos administradores que se sacan a la vez dejan al menos uno', async () => {
    const other = (await t.staff('sol@fm.test', 'ADMIN')).c;
    const { members } = (await admin.get('/api/admin/team')).body as TeamDto;
    const id = (email: string) => members.find((m) => m.email === email)!.id;
    await Promise.all([admin.delete(`/api/admin/team/${id('sol@fm.test')}`).send({ reason }), other.delete(`/api/admin/team/${id(STAFF)}`).send({ reason })]);
    expect(await t.db.userRole.count({ where: { role: 'ADMIN' } })).toBe(1);
  });
});

it('el inicio resume ingresos, vencimientos y seguimientos', async () => {
  const p = await create([{ serviceId: await service('Clase'), quantity: 8 }], { validityDays: 5 });
  const u = await t.user('ana@mail.test', 'STUDENT');
  await payment(u.id, p, { paidOn: '2026-12-02' }).expect(204);
  await payment(u.id, p, { paidOn: '2026-12-14', amount: '50', currency: 'USD', replace: true }).expect(204);
  await admin.post('/api/admin/contacts').send({ name: 'Gonzalo', source: 'WEB', nextAction: 'Llamar', nextActionOn: '2026-12-15' }).expect(201);
  const get = async (range: string) => (await admin.get(`/api/admin/dashboard?range=${range}`).expect(200)).body;
  expect(await get('month')).toMatchObject({
    income: [{ currency: 'UYU', amount: '1800.00' }, { currency: 'USD', amount: '50.00' }],
    users: { active: 1, individual: 1, company: 0, expiringSoon: 1 }, contacts: { fresh: 1, due: [{ name: 'Gonzalo', nextActionOn: '2026-12-15' }] },
  });
  expect((await get('week')).income).toEqual([{ currency: 'USD', amount: '50.00' }]);
  expect((await get('today')).income).toEqual([]);
});
