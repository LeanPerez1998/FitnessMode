/**
 * Tareas de operación, para correr desde la máquina de quien administra:
 *   pnpm -F @fz/api admin seed                  datos de ejemplo (solo desarrollo)
 *   pnpm -F @fz/api admin invite-admin <mail>   primer administrador; imprime el enlace para activar
 *   pnpm -F @fz/api admin reset-2fa <mail>      si perdió el teléfono
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.js';
import { audit } from './audit.js';
import { AuthService } from './auth.service.js';
import { CompaniesService } from './companies.service.js';
import { CONFIG, type Config } from './config.js';
import { hashPassword } from './crypto.js';
import { Db } from './db.js';

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
const db = app.get(Db);
const [command, arg = ''] = process.argv.slice(2);
const email = arg.trim().toLowerCase();

async function seed() {
  if (app.get<Config>(CONFIG).NODE_ENV !== 'development') throw new Error('El seed es solo para desarrollo.');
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

async function inviteAdmin() {
  const mail = await db.$transaction(async (tx) => {
    const r = await app.get(AuthService).inviteUser(tx, email, 'ADMIN', 'Vas a administrar FitnessZone.');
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
