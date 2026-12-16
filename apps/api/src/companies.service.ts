import { Inject, Injectable } from '@nestjs/common';
import {
  decideRemoval, localDate, parseEmailsCsv, periodAt, pickLicense, summarize,
  type CompanyDto, type CompanyUsersDto, type ImportResultDto, type LicenseSummary, type SummaryDto,
} from '@fm/domain';
import { audit } from './audit.js';
import { AuthService } from './auth.service.js';
import { BookingsService } from './bookings.service.js';
import { CONFIG, type Config } from './config.js';
import { asDate, contractInForce, dateOnly } from './contract.js';
import { Clock, Db, isUniqueViolation, type Tx } from './db.js';
import type { Prisma } from './generated/client.js';
import { fail, rejection } from './http.js';
import { Mailer, type Mail } from './mail.js';

const companyInclude = {
  contract: { include: { items: { include: { service: { select: { name: true } } } } } },
  licenses: { include: { assignments: { where: { endedAt: null }, select: { id: true } } } },
  admins: { include: { user: { select: { email: true, status: true } } } },
} satisfies Prisma.CompanyInclude;
type CompanyRow = Prisma.CompanyGetPayload<{ include: typeof companyInclude }>;

export interface NewCompany {
  name: string;
  taxId: string;
  country: string;
  currency: string;
  billingEmail: string;
  paymentTerms?: string;
  planName: string;
  /** De qué paquete sale lo que cada persona puede reservar por mes. */
  packageId?: string;
  pricePerLicense?: string;
  licenses: number;
  startsOn: string;
  endsOn?: string;
  autoRenew: boolean;
  adminEmail: string;
  /** Contacto que se convierte en esta empresa (RF-88). */
  contactId?: string;
}

const MAX_IMPORT = 500;

@Injectable()
export class CompaniesService {
  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly auth: AuthService,
    private readonly mailer: Mailer,
    private readonly bookings: BookingsService,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  // --- Lectura ---

  private inForce = (c: CompanyRow) => !!c.contract && contractInForce(c.contract, localDate(this.clock.now(), this.config.TIME_ZONE));

  private async state(tx: Tx, c: CompanyRow) {
    const now = this.clock.now();
    const period = periodAt(now, {
      strategy: this.config.LICENSE_PERIOD, timeZone: this.config.TIME_ZONE, contractStartsOn: dateOnly(c.contract!.startsOn),
    });
    const changesUsed = await tx.assignment.count({
      where: { companyId: c.id, countsAsChange: true, endedAt: { gte: period.countFrom } },
    });
    const licenses = c.licenses.map((l) => ({
      id: l.id, firstUsedAt: l.firstUsedAt, heldUntil: l.heldUntil, occupied: l.assignments.length > 0,
    }));
    return { now, period, changesUsed, licenses, summary: summarize(licenses, changesUsed, now) };
  }

  private summaryDto = (s: LicenseSummary): SummaryDto => ({ ...s, nextReleaseAt: s.nextReleaseAt?.toISOString() ?? null });

  private async toDto(c: CompanyRow): Promise<CompanyDto> {
    const k = c.contract!;
    return {
      id: c.id, name: c.name, taxId: c.taxId, country: c.country, currency: c.currency, billingEmail: c.billingEmail,
      paymentTerms: c.paymentTerms, planName: k.planName, planItems: k.items.map((i) => ({ name: i.service.name, quantity: i.quantity })), pricePerLicense: k.pricePerLicense?.toFixed(2) ?? null,
      startsOn: dateOnly(k.startsOn), endsOn: k.endsOn && dateOnly(k.endsOn), autoRenew: k.autoRenew, contractInForce: this.inForce(c),
      admins: c.admins.map((a) => ({ email: a.user.email, pending: a.user.status === 'INVITED' })),
      summary: this.summaryDto((await this.state(this.db, c)).summary),
    };
  }

  async list(): Promise<CompanyDto[]> {
    const rows = await this.db.company.findMany({ include: companyInclude, orderBy: { name: 'asc' } });
    return Promise.all(rows.map((c) => this.toDto(c)));
  }

  private async find(tx: Tx, id: string): Promise<CompanyRow> {
    const c = await tx.company.findUnique({ where: { id }, include: companyInclude });
    if (!c) throw fail(404, 'NOT_FOUND', 'No encontramos esa empresa.');
    return c;
  }

  async get(id: string): Promise<CompanyDto> {
    return this.toDto(await this.find(this.db, id));
  }

  async users(companyId: string): Promise<CompanyUsersDto> {
    const c = await this.find(this.db, companyId);
    const { summary, now } = await this.state(this.db, c);
    const user = { select: { email: true, name: true, status: true } };
    const [active, blocked] = await Promise.all([
      this.db.assignment.findMany({ where: { companyId, endedAt: null }, include: { user }, orderBy: { createdAt: 'desc' } }),
      this.db.assignment.findMany({ where: { companyId, blockedUntil: { gt: now } }, include: { user }, orderBy: { endedAt: 'desc' } }),
    ]);
    return {
      company: { id: c.id, name: c.name, planName: c.contract!.planName, contractInForce: this.inForce(c) },
      summary: this.summaryDto(summary),
      members: active.map((a) => ({
        assignmentId: a.id, email: a.user.email, name: a.user.name, addedAt: a.createdAt.toISOString(),
        status: a.firstSignInAt ? 'ACTIVE' : 'INVITED',
      })),
      blocked: blocked.map((a) => ({ email: a.user.email, until: a.blockedUntil!.toISOString() })),
    };
  }

  // --- Administración (FitnessMode) ---

  async create(input: NewCompany, actorId: string): Promise<CompanyDto> {
    const { contactId, licenses, adminEmail, packageId, planName, pricePerLicense, startsOn, endsOn, autoRenew, ...company } = input;
    const { id, mail } = await this.db.$transaction(async (tx) => {
      const items = packageId ? (await this.packageItems(tx, packageId)).items : [];
      const { id } = await tx.company.create({
        data: {
          ...company,
          contract: { create: { planName, pricePerLicense, autoRenew, startsOn: asDate(startsOn), endsOn: endsOn ? asDate(endsOn) : null, items: { create: items } } },
          licenses: { createMany: { data: Array.from({ length: licenses }, () => ({})) } },
        },
      });
      await audit(tx, { actorId, action: 'company.created', entity: 'Company', entityId: id, after: { ...input } });
      if (contactId) {
        const { count } = await tx.contact.updateMany({ where: { id: contactId, stage: { not: 'CUSTOMER' } }, data: { companyId: id, stage: 'CUSTOMER', nextAction: null, nextActionOn: null } });
        if (!count) throw fail(409, 'CONVERTED', 'Ese contacto ya es cliente.');
        await audit(tx, { actorId, action: 'contact.converted', entity: 'Contact', entityId: contactId, after: { name: company.name } });
      }
      return { id, mail: await this.linkAdmin(tx, id, company.name, adminEmail, actorId) };
    }).catch((e: unknown) => {
      if (isUniqueViolation(e)) throw fail(409, 'DUPLICATE', 'Ya hay una empresa con ese RUT.');
      throw e;
    });
    await this.mailer.send(mail);
    return this.get(id);
  }

  private async packageItems(tx: Tx, packageId: string) {
    const p = await tx.package.findUnique({ where: { id: packageId }, include: { items: true } });
    if (!p?.active) throw fail(400, 'INVALID', 'Elegí un paquete', { fields: { packageId: 'Elegí un paquete activo' } });
    return { name: p.name, items: p.items.map(({ serviceId, quantity }) => ({ serviceId, quantity })) };
  }

  /** Copia lo que incluye el paquete. Si algo deja de estar incluido, las reservas futuras que lo usaban se cancelan. */
  async setPlan(id: string, packageId: string, reason: string, actorId: string): Promise<CompanyDto> {
    const members = await this.db.$transaction(async (tx) => {
      const c = await this.lock(tx, id);
      const { name, items } = await this.packageItems(tx, packageId);
      await tx.contractItem.deleteMany({ where: { companyId: id } });
      await tx.contract.update({ where: { companyId: id }, data: { planName: name, items: { create: items } } });
      await audit(tx, { actorId, action: 'company.plan_changed', entity: 'Company', entityId: id, before: { planName: c.contract!.planName }, after: { name: c.name, planName: name }, reason });
      return tx.assignment.findMany({ where: { companyId: id, endedAt: null }, select: { userId: true } });
    });
    for (const m of members) await this.bookings.recheck(m.userId);
    return this.get(id);
  }

  private async linkAdmin(tx: Tx, companyId: string, companyName: string, email: string, actorId: string): Promise<Mail> {
    const { user, mail } = await this.auth.inviteUser(tx, email, 'COMPANY_ADMIN', `Vas a administrar los usuarios de ${companyName} en FitnessMode.`);
    const current = await tx.companyAdmin.findUnique({ where: { userId: user.id } });
    if (current && current.companyId !== companyId) throw fail(409, 'ADMIN_ELSEWHERE', 'Ese mail ya administra otra empresa.');
    if (!current) {
      await tx.companyAdmin.create({ data: { userId: user.id, companyId } });
      await audit(tx, { actorId, action: 'company.admin_added', entity: 'Company', entityId: companyId, after: { email } });
    }
    return mail;
  }

  /** Si ya es administrador, vuelve a mandar la invitación. */
  async addAdmin(companyId: string, email: string, actorId: string): Promise<{ emailSent: boolean }> {
    await this.auth.limit(`invite:${email}`, 5, 60 * 60_000);
    const mail = await this.db.$transaction(async (tx) => {
      const c = await this.find(tx, companyId);
      return this.linkAdmin(tx, c.id, c.name, email, actorId);
    });
    return { emailSent: await this.mailer.send(mail) };
  }

  /** RF-65: ampliar en cualquier momento; reducir, solo al renovar (P-03 sigue abierto). */
  async expand(companyId: string, total: number, reason: string, actorId: string): Promise<CompanyDto> {
    await this.db.$transaction(async (tx) => {
      const c = await this.lock(tx, companyId);
      const current = c.licenses.length;
      if (total <= current) throw fail(400, 'ONLY_EXPAND', `La empresa ya tiene ${current} licencias. Solo se pueden reducir al renovar.`);
      await tx.license.createMany({ data: Array.from({ length: total - current }, () => ({ companyId })) });
      await audit(tx, { actorId, action: 'company.licenses_expanded', entity: 'Company', entityId: companyId, before: { licenses: current }, after: { licenses: total }, reason });
    });
    return this.get(companyId);
  }

  // --- Usuarios de la empresa ---

  /** Todo cambio de licencias pasa por acá: dos altas simultáneas no pueden tomar la última. */
  private async lock(tx: Tx, companyId: string): Promise<CompanyRow> {
    await tx.$queryRaw`SELECT 1 FROM "Company" WHERE "id" = ${companyId}::uuid FOR UPDATE`;
    return this.find(tx, companyId);
  }

  private async add(companyId: string, email: string, actorId: string): Promise<Mail> {
    const elsewhere = () => fail(409, 'OTHER_COMPANY', 'Ese mail ya está habilitado por otra empresa.');
    return this.db.$transaction(async (tx) => {
      const c = await this.lock(tx, companyId);
      if (!this.inForce(c)) throw fail(409, 'CONTRACT_EXPIRED', 'El contrato no está vigente. Escribinos para renovarlo.');
      const { licenses, summary, now } = await this.state(tx, c);

      const previous = await tx.assignment.findMany({
        where: { user: { email }, OR: [{ endedAt: null }, { companyId, blockedUntil: { gt: now } }] },
      });
      const active = previous.find((a) => !a.endedAt);
      if (active) throw active.companyId === companyId ? fail(409, 'ALREADY_MEMBER', 'Ese mail ya tiene una licencia.') : elsewhere();
      const blocked = previous[0]?.blockedUntil;
      if (blocked) {
        const until = localDate(blocked, this.config.TIME_ZONE).split('-').reverse().join('/');
        throw fail(409, 'BLOCKED', `Sacaste a esta persona hace poco. La podés volver a agregar desde el ${until}.`, { until: blocked.toISOString() });
      }

      const license = pickLicense(licenses, now);
      if (!license) {
        throw fail(409, 'NO_LICENSES', summary.held
          ? 'No tenés licencias libres: las que quedan están retenidas hasta el mes siguiente. Para sumar gente ahora, contratá más.'
          : 'Usaste todas tus licencias. Para sumar más personas, contratá más.');
      }
      const { user, mail } = await this.auth.inviteUser(tx, email, 'STUDENT', `${c.name} te habilitó para entrenar en FitnessMode.`);
      const a = await tx.assignment.create({ data: { companyId, licenseId: license.id, userId: user.id, createdAt: now } });
      await tx.license.update({ where: { id: license.id }, data: { firstUsedAt: license.firstUsedAt ?? now, heldUntil: null } });
      await audit(tx, { actorId, action: 'member.added', entity: 'Assignment', entityId: a.id, after: { email, companyId } });
      return mail;
    }).catch((e: unknown) => {
      if (isUniqueViolation(e)) throw elsewhere();
      throw e;
    });
  }

  async addMember(companyId: string, email: string, actorId: string): Promise<{ emailSent: boolean }> {
    return { emailSent: await this.mailer.send(await this.add(companyId, email, actorId)) };
  }

  async importCsv(companyId: string, csv: string, actorId: string): Promise<ImportResultDto & { emailSent: boolean }> {
    const { emails, invalid } = parseEmailsCsv(csv);
    if (emails.length > MAX_IMPORT) throw fail(400, 'TOO_MANY', `El archivo tiene ${emails.length} mails. Subí hasta ${MAX_IMPORT} por vez.`);
    if (!emails.length) throw fail(400, 'EMPTY', 'No encontramos ningún mail en el archivo.');
    const added: string[] = [];
    const mails: Mail[] = [];
    const rejected = invalid.map((i) => ({ email: i.value, reason: `Línea ${i.line}: no hay un mail válido.` }));
    for (const email of emails) {
      try {
        mails.push(await this.add(companyId, email, actorId));
        added.push(email);
      } catch (e) {
        rejected.push({ email, reason: rejection(e) });
      }
    }
    return { added, rejected, emailSent: await this.mailer.send(...mails) };
  }

  async removeMember(companyId: string, assignmentId: string, actorId: string): Promise<{ licenseHeldUntil: string | null; blockedUntil: string | null }> {
    const decision = await this.db.$transaction(async (tx) => {
      const c = await this.lock(tx, companyId);
      const a = await tx.assignment.findFirst({
        where: { id: assignmentId, companyId, endedAt: null }, include: { user: { include: { roles: true } } },
      });
      if (!a) throw fail(404, 'NOT_FOUND', 'Esa persona ya no está en tu empresa.');
      const { changesUsed, period, now } = await this.state(tx, c);
      const d = decideRemoval({
        contracted: c.licenses.length, changesUsed, period, everSignedIn: a.firstSignInAt !== null,
        countNeverSignedIn: this.config.LICENSE_COUNT_NEVER_SIGNED_IN,
      });
      await tx.assignment.update({ where: { id: a.id }, data: { endedAt: now, countsAsChange: d.countsAsChange, blockedUntil: d.blockedUntil } });
      await tx.license.update({ where: { id: a.licenseId }, data: { heldUntil: d.heldUntil } });
      // Quien además administra algo conserva su sesión: solo pierde el acceso como alumno.
      if (a.user.roles.every((r) => r.role === 'STUDENT')) {
        await this.auth.revokeSessions(tx, a.userId);
        await tx.emailToken.updateMany({ where: { userId: a.userId, purpose: 'INVITE', usedAt: null }, data: { usedAt: new Date() } });
      }
      await audit(tx, {
        actorId, action: 'member.removed', entity: 'Assignment', entityId: a.id, before: { email: a.user.email, companyId },
        after: { countsAsChange: d.countsAsChange, licenseHeldUntil: d.heldUntil?.toISOString() ?? null, blockedUntil: d.blockedUntil?.toISOString() ?? null },
      });
      return { ...d, userId: a.userId };
    });
    await this.bookings.recheck(decision.userId);
    return { licenseHeldUntil: decision.heldUntil?.toISOString() ?? null, blockedUntil: decision.blockedUntil?.toISOString() ?? null };
  }

  async resendInvite(companyId: string, assignmentId: string): Promise<{ emailSent: boolean }> {
    const a = await this.db.assignment.findFirst({
      where: { id: assignmentId, companyId, endedAt: null }, include: { user: true, company: { select: { name: true } } },
    });
    if (!a) throw fail(404, 'NOT_FOUND', 'Esa persona ya no está en tu empresa.');
    if (a.user.status !== 'INVITED') throw fail(409, 'ALREADY_ACTIVE', 'Esa persona ya activó su cuenta.');
    await this.auth.limit(`invite:${a.user.email}`, 5, 60 * 60_000);
    const mail = await this.db.$transaction((tx) => this.auth.inviteMail(tx, a.user, `${a.company.name} te habilitó para entrenar en FitnessMode.`));
    return { emailSent: await this.mailer.send(mail) };
  }
}
