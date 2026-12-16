import { Injectable } from '@nestjs/common';
import {
  addDays, CSV_NAME, CSV_PHONE, csvColumn, isEmail, normalizeEmail, parseCsv, parseEmailsCsv, toCsv, USER_FILTERS, type BulkResultDto, type ImportResultDto, type NoteDto, type UserDetailDto, type UserFilter, type UserRowDto, type UsersPageDto,
} from '@fm/domain';
import { audit } from './audit.js';
import { AuthService } from './auth.service.js';
import { BookingsService } from './bookings.service.js';
import { asDate, contractInForce, contractWhere, dateOnly } from './contract.js';
import { Db, type Tx } from './db.js';
import type { NoteKind, Prisma, UserStatus } from './generated/client.js';
import { fail, rejection } from './http.js';
import { Mailer, type Mail } from './mail.js';
import { dmy, PlansService } from './plans.service.js';

const PAGE = 50;
const MAX_IMPORT = 500;
const STAFF = ['ADMIN', 'SUPPORT'];
const INVITE_TEXT = 'Te habilitaron para entrenar en FitnessMode.';

const rowInclude = {
  roles: true,
  plans: { orderBy: { endsOn: 'desc' } },
  assignments: { orderBy: { createdAt: 'desc' }, include: { company: { include: { contract: true } } } },
  sessions: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } },
} satisfies Prisma.UserInclude;
type UserRow = Prisma.UserGetPayload<{ include: typeof rowInclude }>;

export interface UserQuery {
  q?: string;
  situation?: UserFilter;
  type?: 'INDIVIDUAL' | 'COMPANY';
  packageId?: string;
  expiring?: boolean;
  page: number;
}
export type StatusAction = 'ENABLE' | 'SUSPEND' | 'DISABLE';

export const student: Prisma.UserWhereInput = { roles: { some: { role: 'STUDENT' } } };
export const noteInclude = { author: { select: { name: true, email: true } } } satisfies Prisma.NoteInclude;
export const noteDto = (n: Prisma.NoteGetPayload<{ include: typeof noteInclude }>): NoteDto =>
  ({ id: n.id, kind: n.kind, body: n.body, at: n.at.toISOString(), author: n.author.name ?? n.author.email });

const livePlan = (today: string): Prisma.PlanWhereInput => ({ endedAt: null, startsOn: { lte: asDate(today) }, endsOn: { gte: asDate(today) } });
export const companyCovered = (today: string): Prisma.UserWhereInput => ({ assignments: { some: { endedAt: null, company: { contract: contractWhere(today) } } } });

/** Filtro equivalente al `situation` de `row`, para que los contadores y la lista digan lo mismo. */
export function situationWhere(s: UserFilter, today: string): Prisma.UserWhereInput {
  const covered: Prisma.UserWhereInput = { OR: [{ plans: { some: livePlan(today) } }, companyCovered(today)] };
  const had: Prisma.UserWhereInput = { OR: [{ plans: { some: { OR: [{ endedAt: { not: null } }, { endsOn: { lt: asDate(today) } }] } } }, { assignments: { some: {} } }] };
  switch (s) {
    case 'PENDING': return { status: { in: ['INVITED', 'PENDING_VERIFICATION'] } };
    case 'SUSPENDED': return { status: 'SUSPENDED' };
    case 'DISABLED': return { status: 'DISABLED' };
    case 'ACTIVE': return { status: 'ENABLED', AND: [covered] };
    case 'EXPIRED': return { status: 'ENABLED', NOT: covered, AND: [had] };
    case 'NO_PLAN': return { status: 'ENABLED', NOT: { OR: [covered, had] } };
  }
}

/** Planes que vencen en los próximos 7 días y no tienen otro que los continúe. */
export const expiringWhere = (today: string): Prisma.UserWhereInput => {
  const limit = asDate(addDays(today, 7));
  return {
    status: 'ENABLED',
    plans: { some: { ...livePlan(today), base: true, endsOn: { gte: asDate(today), lte: limit } }, none: { base: true, endedAt: null, endsOn: { gt: limit } } },
  };
};

@Injectable()
export class UsersService {
  constructor(
    private readonly db: Db,
    private readonly auth: AuthService,
    private readonly plans: PlansService,
    private readonly bookings: BookingsService,
    private readonly mailer: Mailer,
  ) {}

  // --- Lectura ---

  private row(u: UserRow, today: string): UserRowDto {
    const assignment = u.assignments.find((a) => !a.endedAt);
    const contract = assignment?.company.contract;
    const byCompany = !!contract && contractInForce(contract, today);
    const live = u.plans.filter((p) => !p.endedAt && dateOnly(p.startsOn) <= today && dateOnly(p.endsOn) >= today);
    const past = u.plans.filter((p) => p.endedAt || dateOnly(p.endsOn) < today);
    const plan = live.find((p) => p.base) ?? live[0] ?? past[0];
    const situation: UserFilter = u.status === 'SUSPENDED' || u.status === 'DISABLED' ? u.status
      : u.status !== 'ENABLED' ? 'PENDING'
      : byCompany || live.length ? 'ACTIVE' : past.length || u.assignments.length ? 'EXPIRED' : 'NO_PLAN';
    return {
      id: u.id, email: u.email, name: u.name, status: u.status, situation, companyName: assignment?.company.name ?? null,
      planName: byCompany ? contract.planName : plan?.name ?? null,
      endsOn: byCompany ? contract.endsOn && dateOnly(contract.endsOn) : plan ? dateOnly(plan.endsOn) : null,
      lastSignInAt: u.sessions[0]?.createdAt.toISOString() ?? null,
    };
  }

  private where({ q, type, packageId, expiring, situation }: UserQuery, today: string): { base: Prisma.UserWhereInput; full: Prisma.UserWhereInput } {
    const contains = { contains: q, mode: 'insensitive' as const };
    const inCompany = { endedAt: null };
    const base: Prisma.UserWhereInput = {
      AND: [
        student,
        q ? { OR: [{ email: contains }, { name: contains }, { phone: contains }] } : {},
        type ? { assignments: type === 'COMPANY' ? { some: inCompany } : { none: inCompany } } : {},
        packageId ? { plans: { some: { ...livePlan(today), packageId } } } : {},
        expiring ? expiringWhere(today) : {},
      ],
    };
    return { base, full: situation ? { AND: [base, situationWhere(situation, today)] } : base };
  }

  async list(query: UserQuery): Promise<UsersPageDto> {
    const today = this.plans.today();
    const { base, full } = this.where(query, today);
    const [rows, total, counts] = await Promise.all([
      this.db.user.findMany({ where: full, include: rowInclude, orderBy: { id: 'desc' }, skip: query.page * PAGE, take: PAGE }),
      this.db.user.count({ where: full }),
      Promise.all(USER_FILTERS.map(async (s) => [s, await this.db.user.count({ where: { AND: [base, situationWhere(s, today)] } })] as const)),
    ]);
    return { items: rows.map((u) => this.row(u, today)), total, counts: Object.fromEntries(counts) as Record<UserFilter, number> };
  }

  async exportCsv(query: UserQuery, actorId: string): Promise<string> {
    const today = this.plans.today();
    const rows = await this.db.user.findMany({ where: this.where(query, today).full, include: rowInclude, orderBy: { id: 'desc' } });
    await audit(this.db, { actorId, action: 'users.exported', entity: 'User', entityId: '-', after: { rows: rows.length } });
    const label: Record<UserFilter, string> = { ACTIVE: 'Habilitado', PENDING: 'Pendiente', NO_PLAN: 'Sin plan', EXPIRED: 'Vencido', SUSPENDED: 'Suspendido', DISABLED: 'Dado de baja' };
    return toCsv([['Nombre', 'Mail', 'Teléfono', 'Estado', 'Plan', 'Empresa', 'Vence'], ...rows.map((u) => {
      const r = this.row(u, today);
      return [r.name, r.email, u.phone, label[r.situation], r.planName, r.companyName, r.endsOn && dmy(r.endsOn)];
    })]);
  }

  private async find(tx: Tx, id: string): Promise<UserRow> {
    const u = await tx.user.findFirst({ where: { id, ...student }, include: rowInclude });
    if (!u) throw fail(404, 'NOT_FOUND', 'No encontramos a esa persona.');
    return u;
  }

  async get(id: string): Promise<UserDetailDto> {
    const today = this.plans.today();
    const u = await this.find(this.db, id);
    const a = u.assignments.find((x) => !x.endedAt);
    const contract = a?.company.contract;
    const [plans, notes, credits, bookings] = await Promise.all([
      this.plans.plansOf(id),
      // Incluye las notas de cuando era un contacto (RF-88).
      this.db.note.findMany({ where: { OR: [{ userId: id }, { contact: { userId: id } }] }, include: noteInclude, orderBy: { id: 'desc' } }),
      this.db.creditMove.findMany({ where: { planItem: { plan: { userId: id } } }, include: { planItem: { include: { service: true } } }, orderBy: { id: 'desc' }, take: 50 }),
      this.bookings.history(id),
    ]);
    return {
      ...this.row(u, today), phone: u.phone, createdAt: u.createdAt.toISOString(), staff: u.roles.some((r) => STAFF.includes(r.role)),
      company: a && contract ? { id: a.company.id, name: a.company.name, planName: contract.planName, contractInForce: contractInForce(contract, today) } : null,
      plans, notes: notes.map(noteDto),
      credits: credits.map((c) => ({ at: c.at.toISOString(), service: c.planItem.service.name, delta: c.delta, reason: c.reason })),
      bookings,
    };
  }

  // --- Alta e invitación ---

  private async inviteOne(input: { email: string; name?: string | null; phone?: string | null }, actorId: string): Promise<{ id: string; mail: Mail }> {
    return this.db.$transaction(async (tx) => {
      const existing = await tx.user.findFirst({ where: { email: input.email, ...student } });
      if (existing) throw fail(409, 'DUPLICATE', 'Ya hay un usuario con ese mail.', { id: existing.id });
      const { user, mail } = await this.auth.inviteUser(tx, input.email, 'STUDENT', INVITE_TEXT);
      const current = await tx.user.findUniqueOrThrow({ where: { id: user.id } });
      await tx.user.update({ where: { id: user.id }, data: { name: current.name ?? input.name, phone: current.phone ?? input.phone } });
      await audit(tx, { actorId, action: 'user.invited', entity: 'User', entityId: user.id, after: { email: input.email } });
      return { id: user.id, mail };
    });
  }

  async invite(input: { email: string; name: string | null; phone: string | null }, actorId: string): Promise<{ id: string; emailSent: boolean }> {
    const { id, mail } = await this.inviteOne(input, actorId);
    return { id, emailSent: await this.mailer.send(mail) };
  }

  async importCsv(csv: string, actorId: string): Promise<ImportResultDto & { emailSent: boolean }> {
    const { emails, invalid } = parseEmailsCsv(csv);
    if (emails.length > MAX_IMPORT) throw fail(400, 'TOO_MANY', `El archivo tiene ${emails.length} mails. Subí hasta ${MAX_IMPORT} por vez.`);
    if (!emails.length) throw fail(400, 'EMPTY', 'No encontramos ningún mail en el archivo.');
    // Nombre y teléfono son opcionales: se toman si el archivo trae esas columnas.
    const [head = [], ...rows] = parseCsv(csv);
    const [nameAt, phoneAt] = [csvColumn(head, ...CSV_NAME), csvColumn(head, ...CSV_PHONE)];
    const details = new Map(rows.map((r) => [r.map(normalizeEmail).find(isEmail), { name: r[nameAt]?.slice(0, 200) || null, phone: r[phoneAt]?.slice(0, 40) || null }]));
    const added: string[] = [];
    const mails: Mail[] = [];
    const rejected = invalid.map((i) => ({ email: i.value, reason: `Línea ${i.line}: no hay un mail válido.` }));
    for (const email of emails) {
      try {
        mails.push((await this.inviteOne({ email, ...details.get(email) }, actorId)).mail);
        added.push(email);
      } catch (e) {
        rejected.push({ email, reason: rejection(e) });
      }
    }
    return { added, rejected, emailSent: await this.mailer.send(...mails) };
  }

  async resendInvite(id: string): Promise<{ emailSent: boolean }> {
    const u = await this.find(this.db, id);
    if (u.status !== 'INVITED') throw fail(409, 'ALREADY_ACTIVE', 'Esa persona no tiene una invitación pendiente.');
    await this.auth.limit(`invite:${u.email}`, 5, 60 * 60_000);
    const mail = await this.db.$transaction((tx) => this.auth.inviteMail(tx, u, INVITE_TEXT));
    return { emailSent: await this.mailer.send(mail) };
  }

  // --- Cambios ---

  private async lock(tx: Tx, id: string): Promise<UserRow> {
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const u = await this.find(tx, id);
    if (u.roles.some((r) => STAFF.includes(r.role))) throw fail(403, 'STAFF', 'Es parte del equipo: su acceso se maneja desde Equipo.');
    return u;
  }

  async update(id: string, data: { name: string; phone: string | null }, actorId: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const u = await this.lock(tx, id);
      await tx.user.update({ where: { id }, data });
      await audit(tx, { actorId, action: 'user.updated', entity: 'User', entityId: id, before: { name: u.name, phone: u.phone }, after: { email: u.email, ...data } });
    });
  }

  /** RF-80: todo cambio de estado lleva motivo. Suspender o dar de baja corta la sesión al instante. */
  async setStatus(id: string, action: StatusAction, reason: string, actorId: string): Promise<void> {
    const mail = await this.db.$transaction(async (tx) => {
      const u = await this.lock(tx, id);
      const off = u.status === 'SUSPENDED' || u.status === 'DISABLED';
      let status: UserStatus;
      if (action === 'ENABLE') {
        if (!off) throw fail(409, 'NO_CHANGE', u.status === 'ENABLED' ? 'La cuenta ya está habilitada.' : 'Todavía no activó su cuenta.');
        // Quien nunca confirmó su mail vuelve a estar invitado: habilitarlo no prueba que el mail sea suyo.
        status = u.emailVerifiedAt ? 'ENABLED' : 'INVITED';
      } else if (action === 'SUSPEND') {
        if (u.status !== 'ENABLED') throw fail(409, 'NO_CHANGE', off ? 'La cuenta ya está suspendida o dada de baja.' : 'Todavía no activó su cuenta. Podés darla de baja.');
        status = 'SUSPENDED';
      } else {
        if (u.status === 'DISABLED') throw fail(409, 'NO_CHANGE', 'La cuenta ya está dada de baja.');
        status = 'DISABLED';
      }
      await tx.user.update({ where: { id }, data: { status } });
      if (status === 'SUSPENDED' || status === 'DISABLED') {
        await this.auth.revokeSessions(tx, id);
        await tx.emailToken.updateMany({ where: { userId: id, usedAt: null }, data: { usedAt: new Date() } });
      }
      await audit(tx, { actorId, action: 'user.status_changed', entity: 'User', entityId: id, before: { status: u.status }, after: { email: u.email, status }, reason });
      return status === 'INVITED' ? this.auth.inviteMail(tx, u, INVITE_TEXT) : null;
    });
    if (mail) await this.mailer.send(mail);
    // Suspendido o dado de baja: libera los lugares que tenía reservados.
    if (action !== 'ENABLE') await this.bookings.recheck(id);
  }

  async bulk(
    input: { ids: string[]; reason: string } & ({ action: 'ENABLE' | 'SUSPEND' } | { action: 'CREDITS'; serviceId: string; delta: number }), actorId: string,
  ): Promise<BulkResultDto> {
    const users = await this.db.user.findMany({ where: { id: { in: input.ids } }, select: { id: true, email: true } });
    const result: BulkResultDto = { done: 0, rejected: [] };
    for (const u of users) {
      try {
        if (input.action === 'CREDITS') await this.plans.adjustCredits(u.id, input, actorId);
        else await this.setStatus(u.id, input.action, input.reason, actorId);
        result.done++;
      } catch (e) {
        result.rejected.push({ email: u.email, reason: rejection(e) });
      }
    }
    return result;
  }

  async addNote(id: string, kind: NoteKind, body: string, actorId: string): Promise<void> {
    await this.find(this.db, id);
    await this.db.note.create({ data: { userId: id, kind, body, authorId: actorId } });
  }
}
