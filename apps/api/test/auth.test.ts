import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { matchTotp, totpCode, totpStep } from '../src/crypto.js';
import { PASSWORD, startApp, type TestApp } from './helpers.js';

let t: TestApp;
beforeAll(async () => { t = await startApp(); });
afterAll(() => t.app.close());
beforeEach(() => t.reset());

const account = { email: 'sofia@mail.test', password: PASSWORD, name: 'Sofía', terms: true, fitness: true };

describe('registro', () => {
  it('pide confirmar el mail antes de entrar', async () => {
    await t.client().post('/api/auth/register').send(account).expect(204);
    const token = t.tokenFor(account.email);
    expect((await t.client().post('/api/auth/login').send(account).expect(403)).body.code).toBe('EMAIL_NOT_VERIFIED');
    await t.client().post('/api/auth/verify-email').send({ token }).expect(400); // el login mandó uno nuevo
    await t.client().post('/api/auth/verify-email').send({ token: t.tokenFor(account.email) }).expect(204);
    const me = (await (await t.login(account.email)).get('/api/auth/me').expect(200)).body;
    expect(me).toMatchObject({ roles: ['STUDENT'], mfa: 'ok', access: { active: false } });
  });
  it('responde igual si el mail ya existe, sin tocar esa cuenta', async () => {
    await t.user(account.email, 'STUDENT');
    await t.client().post('/api/auth/register').send({ ...account, password: 'otra-clave-distinta' }).expect(204);
    await t.login(account.email);
  });
  it('una invitación descarta la contraseña que puso otro sin verificar el mail', async () => {
    const admin = (await t.staff('leandro@fz.test', 'ADMIN')).c;
    const c = await t.company(admin, 1);
    await t.client().post('/api/auth/register').send({ ...account, password: 'clave-del-intruso' }).expect(204);
    const verify = t.tokenFor(account.email);
    await c.c.post('/api/company/users').send({ email: account.email }).expect(201);
    await t.client().post('/api/auth/verify-email').send({ token: verify });
    await t.client().post('/api/auth/login').send({ email: account.email, password: 'clave-del-intruso' }).expect(401);
    await t.activate(account.email);
    await t.login(account.email);
  });
});

describe('sesiones', () => {
  it('cambiar la contraseña cierra todas las sesiones y el enlace sirve una vez', async () => {
    await t.user('a@mail.test', 'STUDENT');
    const old = await t.login('a@mail.test');
    await t.client().post('/api/auth/forgot-password').send({ email: 'a@mail.test' }).expect(204);
    const body = { token: t.tokenFor('a@mail.test'), password: 'clave-nueva-123' };
    const codes = await Promise.all([1, 2].map(() => t.client().post('/api/auth/reset-password').send(body).then((r) => r.status)));
    expect(codes.sort()).toEqual([204, 400]);
    await old.get('/api/auth/me').expect(401);
    await t.login('a@mail.test', 'clave-nueva-123');
  });
  it('renueva el token corto con la sesión, y cerrar en todos los dispositivos corta ambos', async () => {
    await t.user('a@mail.test', 'STUDENT');
    const login = await t.client().post('/api/auth/login').send({ email: 'a@mail.test', password: PASSWORD });
    const session = (login.headers['set-cookie'] as unknown as string[]).find((x) => x.startsWith('fz_session'))!;
    expect(session).toMatch(/HttpOnly/);
    const renewed = await t.client().get('/api/auth/me').set('Cookie', session).expect(200);
    expect(String(renewed.headers['set-cookie'])).toContain('fz_access');
    await (await t.login('a@mail.test')).post('/api/auth/logout-all').expect(204);
    await t.client().get('/api/auth/me').set('Cookie', session).expect(401);
    await t.client().get('/api/auth/me').set('Cookie', renewed.headers['set-cookie']!).expect(401);
  });
  it('limita los intentos de contraseña', async () => {
    await t.user('a@mail.test', 'STUDENT');
    for (let i = 0; i < 20; i++) await t.client().post('/api/auth/login').send({ email: 'a@mail.test', password: 'mala' }).expect(401);
    await t.client().post('/api/auth/login').send({ email: 'a@mail.test', password: PASSWORD }).expect(429);
  });
  it('suspender corta la sesión abierta', async () => {
    const u = await t.user('a@mail.test', 'STUDENT');
    const c = await t.login('a@mail.test');
    await t.db.user.update({ where: { id: u.id }, data: { status: 'SUSPENDED' } });
    await c.get('/api/auth/me').expect(401);
  });
});

describe('doble factor y permisos', () => {
  it('TOTP cumple el vector de prueba de la RFC 6238', () => {
    expect(totpCode('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1)).toBe('287082');
    expect(matchTotp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', '287082', 65_000)).toBe(1);
    expect(matchTotp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', '287082', 200_000)).toBeNull();
  });
  it('sin el segundo factor no se entra al portal; el código no se puede repetir', async () => {
    const { secret } = await t.staff('leandro@fz.test', 'ADMIN');
    const c = await t.login('leandro@fz.test');
    expect((await c.get('/api/admin/companies').expect(403)).body.code).toBe('MFA_REQUIRED');
    await c.post('/api/auth/mfa/setup').expect(409); // no se puede reemplazar sabiendo solo la contraseña
    const used = (await t.db.user.findFirstOrThrow({ where: { email: 'leandro@fz.test' } })).totpLastStep;
    await c.post('/api/auth/mfa/verify').send({ code: totpCode(secret, used) }).expect(400);
    await c.post('/api/auth/mfa/verify').send({ code: totpCode(secret, used + 1) }).expect(204);
    await c.get('/api/admin/companies').expect(200);
  });
  it('corta la sesión después de 5 códigos errados', async () => {
    const { secret } = await t.staff('leandro@fz.test', 'ADMIN');
    const c = await t.login('leandro@fz.test');
    const wrong = totpCode(secret, 1);
    for (let i = 0; i < 5; i++) await c.post('/api/auth/mfa/verify').send({ code: wrong }).expect(400);
    await c.post('/api/auth/mfa/verify').send({ code: totpCode(secret, totpStep() + 1) }).expect(401);
    await c.get('/api/auth/me').expect(401);
  });
  it('cada rol llega solo hasta donde le corresponde', async () => {
    const support = (await t.staff('soporte@fz.test', 'SUPPORT')).c;
    await support.get('/api/admin/companies').expect(200);
    await support.post('/api/admin/companies').send({}).expect(403);
    await support.get('/api/admin/audit').expect(403);
    await t.user('alumno@mail.test', 'STUDENT');
    const student = await t.login('alumno@mail.test');
    await student.get('/api/admin/companies').expect(403);
    await student.get('/api/company/users').expect(403);
    await t.client().get('/api/admin/companies').expect(401);
    await t.client().get('/api/dev/inbox').expect(404);
  });
});

describe('base de datos', () => {
  it('el log de auditoría no se puede editar ni borrar', async () => {
    await t.staff('leandro@fz.test', 'ADMIN');
    await expect(t.db.auditLog.deleteMany()).rejects.toThrow();
    await expect(t.db.auditLog.updateMany({ data: { reason: 'x' } })).rejects.toThrow();
    expect(await t.db.auditLog.count()).toBeGreaterThan(0);
  });
  it('todas las tablas tienen RLS: Supabase las publica por REST', async () => {
    const open = await t.db.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity`;
    expect(open).toEqual([]);
  });
});
