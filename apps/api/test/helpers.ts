import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppModule, configureApp } from '../src/app.js';
import { CONFIG, loadConfig, type Config } from '../src/config.js';
import { hashPassword, totpCode, totpStep } from '../src/crypto.js';
import { Clock, Db } from '../src/db.js';
import type { Role } from '../src/generated/client.js';
import { Mailer } from '../src/mail.js';

export const PASSWORD = 'clave-de-prueba-1';

export async function startApp(overrides: Partial<Config> = {}) {
  let now: Date | null = null;
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(Clock).useValue({ now: () => now ?? new Date() })
    .overrideProvider(CONFIG).useValue({ ...loadConfig(), ...overrides })
    .compile();
  const app = module.createNestApplication<NestExpressApplication>({ bodyParser: false });
  configureApp(app);
  await app.init();
  const db = app.get(Db);
  const mailer = app.get(Mailer);
  let n = 0;

  const client = () => request.agent(app.getHttpServer());
  const t = {
    app, db, mailer, client,
    at: (iso: string) => { now = new Date(iso); },
    reset: async () => {
      mailer.sent.length = 0;
      await db.$executeRawUnsafe('TRUNCATE "User", "Company", "AuditLog", "RateLimit", "Service", "Package", "Contact", "Program" CASCADE');
    },
    mailTo: (to: string) => mailer.sent.filter((m) => m.to === to).at(-1)!,
    tokenFor: (to: string) => t.mailTo(to).link!.url.split('#')[1]!,
    user: async (email: string, ...roles: Role[]) => db.user.create({
      data: { email, status: 'ENABLED', emailVerifiedAt: new Date(), passwordHash: await hashPassword(PASSWORD), roles: { create: roles.map((role) => ({ role })) } },
    }),
    login: async (email: string, password = PASSWORD) => {
      const c = client();
      await c.post('/api/auth/login').send({ email, password }).expect(200);
      return c;
    },
    /** Entra como personal del portal y completa el doble factor. */
    staff: async (email: string, role: Role) => {
      await t.user(email, role);
      const c = await t.login(email);
      const { body } = await c.post('/api/auth/mfa/setup').expect(200);
      await c.post('/api/auth/mfa/verify').send({ code: totpCode(body.secret, totpStep()) }).expect(204);
      return { c, secret: body.secret as string };
    },
    activate: (email: string) => client().post('/api/auth/activate')
      .send({ token: t.tokenFor(email), name: 'Persona', password: PASSWORD, terms: true, fitness: true }).expect(204),
    company: async (admin: ReturnType<typeof client>, licenses: number, extra: object = {}) => {
      n++;
      const adminEmail = `rrhh${n}@empresa.test`;
      const { body } = await admin.post('/api/admin/companies').send({
        name: `Empresa ${n}`, taxId: `RUT${n}`, country: 'UY', currency: 'UYU', billingEmail: 'f@empresa.test', planName: 'Ilimitado',
        licenses, startsOn: '2026-01-01', autoRenew: true, adminEmail, ...extra,
      }).expect(201);
      await t.activate(adminEmail);
      return { id: body.id as string, adminEmail, c: await t.login(adminEmail) };
    },
  };
  return t;
}
export type TestApp = Awaited<ReturnType<typeof startApp>>;
