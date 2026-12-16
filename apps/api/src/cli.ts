/**
 * Tareas de operación, para correr desde la máquina de quien administra:
 *   pnpm -F @fm/api admin seed                  datos de ejemplo (solo desarrollo)
 *   pnpm -F @fm/api admin invite-admin <mail>   primer administrador; imprime el enlace para activar
 *   pnpm -F @fm/api admin reset-2fa <mail>      si perdió el teléfono
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { addDays, type ContactSource } from '@fm/domain';
import { randomUUID } from 'node:crypto';
import { AppModule } from './app.js';
import { audit } from './audit.js';
import { AuthService } from './auth.service.js';
import { CatalogService } from './catalog.service.js';
import { CompaniesService } from './companies.service.js';
import { CONFIG, type Config } from './config.js';
import { ContactsService } from './contacts.service.js';
import { hashPassword } from './crypto.js';
import { Db } from './db.js';
import { PlansService } from './plans.service.js';

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
const db = app.get(Db);
const [command, arg = ''] = process.argv.slice(2);
const email = arg.trim().toLowerCase();

async function seed() {
  if (app.get<Config>(CONFIG).NODE_ENV !== 'development') throw new Error('El seed es solo para desarrollo.');
  await seedBase();
  await seedPortal();
}

async function seedBase() {
  if (await db.user.count()) return console.log('La base ya tiene datos: no se cargó nada.');
  const { SEED_ADMIN_EMAIL, SEED_COMPANY_ADMIN_EMAIL, SEED_PASSWORD } = process.env;
  if (!SEED_ADMIN_EMAIL || !SEED_COMPANY_ADMIN_EMAIL || !SEED_PASSWORD) throw new Error('Faltan las variables SEED_* en .env');
  const ready = { passwordHash: await hashPassword(SEED_PASSWORD), status: 'ENABLED' as const, emailVerifiedAt: new Date(), acceptedTermsAt: new Date() };
  const admin = await db.user.create({ data: { ...ready, email: SEED_ADMIN_EMAIL, name: 'Leandro', roles: { create: { role: 'ADMIN' } } } });
  await db.user.create({ data: { ...ready, email: SEED_COMPANY_ADMIN_EMAIL, name: 'RR. HH. Andes' } });
  const companies = app.get(CompaniesService);
  const company = await companies.create({
    name: 'Empresa Andes', taxId: '210000000001', country: 'UY', currency: 'UYU', billingEmail: 'facturas@andes.test',
    planName: 'Ilimitado en vivo + on-demand', licenses: 20, startsOn: '2026-04-01', endsOn: '2027-03-31', autoRenew: true,
    adminEmail: SEED_COMPANY_ADMIN_EMAIL,
  }, admin.id);
  for (const name of ['carolina', 'mateo', 'lucia', 'bruno', 'paula']) await companies.addMember(company.id, `${name}@andes.test`, admin.id);
  console.log('Datos de ejemplo cargados. Los accesos están en .env (SEED_*).');
}

/** Catálogo, alumnos y contactos de ejemplo. Los precios son inventados. */
async function seedPortal() {
  const { SEED_ADMIN_EMAIL, SEED_PASSWORD } = process.env;
  if (await db.service.count() || !SEED_PASSWORD) return;
  const admin = await db.user.findUnique({ where: { email: SEED_ADMIN_EMAIL } });
  if (!admin) return;
  const [catalog, plans, contacts] = [app.get(CatalogService), app.get(PlansService), app.get(ContactsService)];
  const today = plans.today();
  const service = async (name: string, kind: 'GROUP_LIVE' | 'ONE_ON_ONE' | 'ON_DEMAND', durationMin: number | null, capacity: number | null) =>
    (await catalog.saveService(null, { name, kind, durationMin, capacity, description: null, discipline: null, active: true }, admin.id)).id;
  const live = await service('Clase grupal en vivo', 'GROUP_LIVE', 45, 30);
  const personal = await service('Sesión personal 1:1', 'ONE_ON_ONE', 45, null);
  const evaluation = await service('Evaluación física inicial', 'ONE_ON_ONE', 30, null);
  const library = await service('Biblioteca on-demand', 'ON_DEMAND', null, null);
  const pack = async (name: string, items: [string, number | null][], UYU: string, extra: { base?: boolean; visibility?: 'PUBLIC' | 'HIDDEN'; featured?: boolean } = {}) =>
    (await catalog.savePackage(null, {
      name, description: null, base: true, validityDays: 30, visibility: 'PUBLIC', companyId: null, featured: false, active: true,
      items: items.map(([serviceId, quantity]) => ({ serviceId, quantity })), prices: { UYU }, ...extra,
    }, admin.id)).id;
  const unlimited = await pack('Ilimitado mensual', [[live, null], [library, null]], '2900', { featured: true });
  const eight = await pack('8 clases en vivo', [[live, 8], [evaluation, 1]], '1800');
  await pack('Solo on-demand', [[library, null]], '900');
  await pack('Clase suelta', [[live, 1]], '350', { base: false });
  await pack('Personal 4 sesiones', [[personal, 4], [library, null]], '4800', { visibility: 'HIDDEN' });

  const ready = { passwordHash: await hashPassword(SEED_PASSWORD), status: 'ENABLED' as const, emailVerifiedAt: new Date(), acceptedTermsAt: new Date(), fitnessDeclaredAt: new Date() };
  const student = (name: string, email: string) => db.user.upsert({ where: { email }, update: {}, create: { ...ready, name, email, roles: { create: { role: 'STUDENT' } } } });
  const [ana, pablo, lucia] = [await student('Ana Vázquez', 'ana@mail.test'), await student('Pablo Acosta', 'pablo@mail.test'), await student('Lucía Fernández', 'lucia@mail.test')];
  await student('Federico Silva', 'federico@mail.test');
  const pay = (userId: string, packageId: string, amount: string, method: 'TRANSFER' | 'CASH') =>
    plans.pay({ id: randomUUID(), userId, packageId, amount, currency: 'UYU', method, paidOn: today, reference: null, replace: false }, admin.id);
  await pay(ana.id, eight, '1800', 'TRANSFER');
  await pay(pablo.id, unlimited, '2900', 'CASH');
  await plans.courtesy(lucia.id, { packageId: unlimited, endsOn: addDays(today, 5), reason: 'Canje por difusión', replace: false }, admin.id);

  const contact = async (name: string, source: ContactSource, interest: string, stage: 'NEW' | 'CONTACTED' | 'CALL' | 'TRIAL', nextAction: string, days: number, isCompany = false) => {
    const { id } = await contacts.create({ name, source, interest, isCompany, nextAction, nextActionOn: addDays(today, days), email: null, phone: null, companyName: null }, true, admin.id);
    if (stage !== 'NEW') await contacts.move(id, stage, null, admin.id);
  };
  await contact('Romina Castro', 'INSTAGRAM', 'Plan individual', 'NEW', 'Responder', 0);
  await contact('Estudio Contable Norte', 'WEB', '25 licencias', 'NEW', 'Enviar propuesta', 1, true);
  await contact('Gonzalo Ríos', 'WHATSAPP', 'Sesiones 1:1', 'CONTACTED', 'Llamar', 1);
  await contact('Clínica Sur', 'EVENT', 'Pausa activa', 'TRIAL', 'Cerrar propuesta', 3, true);
  console.log('Catálogo, alumnos y contactos de ejemplo cargados.');
}

async function inviteAdmin() {
  const mail = await db.$transaction(async (tx) => {
    const r = await app.get(AuthService).inviteUser(tx, email, 'ADMIN', 'Vas a administrar FitnessMode.');
    await audit(tx, { actorId: null, action: 'user.role_granted', entity: 'User', entityId: r.user.id, after: { role: 'ADMIN' }, reason: 'CLI' });
    return r.mail;
  });
  console.log(`${mail.text}\n${mail.link?.url}`);
}

async function resetMfa() {
  await db.$transaction(async (tx) => {
    const user = await tx.user.update({ where: { email }, data: { totpSecret: null, totpConfirmedAt: null } });
    await app.get(AuthService).revokeSessions(tx, user.id);
    await audit(tx, { actorId: null, action: 'user.mfa_reset', entity: 'User', entityId: user.id, reason: 'CLI' });
  });
  console.log('Listo: va a configurar el doble factor en su próximo ingreso.');
}

const commands: Record<string, () => Promise<void>> = { seed, 'invite-admin': inviteAdmin, 'reset-2fa': resetMfa };
try {
  const run = commands[command ?? ''];
  if (!run || (command !== 'seed' && !email.includes('@'))) throw new Error('Uso: seed | invite-admin <mail> | reset-2fa <mail>');
  await run();
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
} finally {
  await app.close();
}
