import { Inject, Injectable } from '@nestjs/common';
import {
  addDays, localDate, nextStart, planState, toCsv, type Currency, type PaymentDto, type PaymentMethod, type PaymentsPageDto, type PlanDto,
} from '@fm/domain';
import { audit } from './audit.js';
import { BookingsService } from './bookings.service.js';
import { CONFIG, type Config } from './config.js';
import { asDate, contractWhere, dateOnly } from './contract.js';
import { Clock, Db, isUniqueViolation, type Tx } from './db.js';
import type { Prisma } from './generated/client.js';
import { fail } from './http.js';

const planInclude = { items: { include: { service: { select: { name: true } } }, orderBy: { id: 'asc' } } } satisfies Prisma.PlanInclude;
type PlanRow = Prisma.PlanGetPayload<{ include: typeof planInclude }>;

export interface NewPayment {
  id: string;
  userId: string;
  packageId: string;
  amount: string;
  currency: Currency;
  method: PaymentMethod;
  paidOn: string;
  reference: string | null;
  replace: boolean;
}

export interface PaymentFilter {
  q?: string;
  userId?: string;
  packageId?: string;
  status?: 'APPROVED' | 'VOIDED';
  method?: PaymentMethod;
  currency?: Currency;
  from?: string;
  to?: string;
  page: number;
}

const PAGE = 50;

/** Planes, créditos y pagos. Todo cambio bloquea antes a la persona, para que no se pisen dos a la vez. */
@Injectable()
export class PlansService {
  constructor(private readonly db: Db, private readonly clock: Clock, private readonly bookings: BookingsService, @Inject(CONFIG) private readonly config: Config) {}

  today = () => localDate(this.clock.now(), this.config.TIME_ZONE);

  private dates = (p: { startsOn: Date; endsOn: Date; endedAt: Date | null }) =>
    ({ startsOn: dateOnly(p.startsOn), endsOn: dateOnly(p.endsOn), ended: p.endedAt !== null });

  // --- Lectura ---

  async plansOf(userId: string, onlyLive = false): Promise<PlanDto[]> {
    const today = this.today();
    const rows = await this.db.plan.findMany({
      where: { userId, ...(onlyLive && { endedAt: null, endsOn: { gte: asDate(today) } }) },
      include: planInclude, orderBy: [{ startsOn: 'desc' }, { id: 'desc' }],
    });
    const balances = await this.balances(this.db, rows);
    return rows.map((p): PlanDto => ({
      id: p.id, name: p.name, base: p.base, source: p.source, state: planState(this.dates(p), today), startsOn: dateOnly(p.startsOn), endsOn: dateOnly(p.endsOn),
      items: p.items.map((i) => ({ id: i.id, serviceId: i.serviceId, name: i.service.name, balance: i.unlimited ? null : balances.get(i.id) ?? 0 })),
    }));
  }

  private async balances(tx: Tx, plans: PlanRow[]): Promise<Map<string, number>> {
    const ids = plans.flatMap((p) => p.items.filter((i) => !i.unlimited).map((i) => i.id));
    const sums = await tx.creditMove.groupBy({ by: ['planItemId'], where: { planItemId: { in: ids } }, _sum: { delta: true } });
    return new Map(sums.map((s) => [s.planItemId, s._sum.delta ?? 0]));
  }

  // --- Dar un plan ---

  private async lock(tx: Tx, userId: string) {
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${userId}::uuid FOR UPDATE`;
    const user = await tx.user.findFirst({ where: { id: userId, roles: { some: { role: 'STUDENT' } } } });
    if (!user) throw fail(404, 'NOT_FOUND', 'No encontramos a esa persona.');
    return user;
  }

  private async grant(tx: Tx, input: { userId: string; packageId: string; source: 'PAYMENT' | 'COURTESY'; endsOn?: string; replace: boolean; actorId: string; reason: string }) {
    const user = await this.lock(tx, input.userId);
    if (user.status === 'SUSPENDED' || user.status === 'DISABLED') throw fail(409, 'ACCOUNT_DISABLED', 'La cuenta no está habilitada. Habilitala antes de darle un plan.');
    const pack = await tx.package.findUnique({ where: { id: input.packageId }, include: { items: true } });
    if (!pack?.active) throw fail(409, 'PACKAGE_INACTIVE', 'Ese paquete ya no está activo.');

    const today = this.today();
    const now = this.clock.now();
    const assignment = await tx.assignment.findFirst({ where: { userId: user.id, endedAt: null, company: { contract: contractWhere(today) } } });
    if (pack.companyId && assignment?.companyId !== pack.companyId) throw fail(409, 'OTHER_COMPANY', 'Ese paquete es exclusivo de una empresa, y esta persona no está en ella.');
    if (pack.base && assignment) throw fail(409, 'COMPANY_PLAN', 'Ya tiene el plan de su empresa. Solo podés sumarle paquetes que se agregan al plan.');

    const live = pack.base ? await tx.plan.findMany({ where: { userId: user.id, base: true, endedAt: null, endsOn: { gte: asDate(today) } } }) : [];
    if (input.replace) {
      for (const p of live) await this.end(tx, p, input.actorId, `Reemplazado por ${pack.name}`);
    }
    const startsOn = input.replace ? today : nextStart(live.map(this.dates), today);
    const endsOn = input.endsOn ?? addDays(startsOn, pack.validityDays - 1);
    if (endsOn < startsOn) {
      throw fail(400, 'INVALID', 'Fecha inválida', { fields: { endsOn: startsOn === today ? 'Elegí una fecha desde hoy' : `Ya tiene un plan: este empezaría el ${dmy(startsOn)}. Elegí una fecha posterior o reemplazá el actual.` } });
    }
    const plan = await tx.plan.create({
      data: {
        userId: user.id, packageId: pack.id, name: pack.name, base: pack.base, source: input.source, startsOn: asDate(startsOn), endsOn: asDate(endsOn), createdAt: now,
        items: { create: pack.items.map((i) => ({ serviceId: i.serviceId, unlimited: i.quantity === null, moves: i.quantity === null ? undefined : { create: { delta: i.quantity, reason: `Incluidos en ${pack.name}`, actorId: input.actorId, at: now } } })) },
      },
    });
    await audit(tx, {
      actorId: input.actorId, action: 'plan.granted', entity: 'User', entityId: user.id, reason: input.reason,
      after: { email: user.email, planName: pack.name, source: input.source, startsOn, endsOn },
    });
    return plan;
  }

  async courtesy(userId: string, input: { packageId: string; endsOn: string; reason: string; replace: boolean }, actorId: string): Promise<void> {
    await this.db.$transaction((tx) => this.grant(tx, { ...input, userId, source: 'COURTESY', actorId }));
    if (input.replace) await this.bookings.recheck(userId);
  }

  private async end(tx: Tx, plan: { id: string; userId: string; name: string }, actorId: string, reason: string): Promise<void> {
    await tx.plan.update({ where: { id: plan.id }, data: { endedAt: this.clock.now() } });
    await audit(tx, { actorId, action: 'plan.canceled', entity: 'User', entityId: plan.userId, after: { planName: plan.name }, reason });
  }

  /** Plan todavía no terminado de esa persona, con la persona ya bloqueada. */
  private async live(tx: Tx, userId: string, planId: string) {
    const user = await this.lock(tx, userId);
    const plan = await tx.plan.findFirst({ where: { id: planId, userId } });
    if (!plan) throw fail(404, 'NOT_FOUND', 'No encontramos ese plan.');
    if (plan.endedAt) throw fail(409, 'PLAN_ENDED', 'Ese plan ya está cancelado.');
    return { user, plan };
  }

  async cancel(userId: string, planId: string, reason: string, actorId: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const { plan } = await this.live(tx, userId, planId);
      if (dateOnly(plan.endsOn) < this.today()) throw fail(409, 'PLAN_ENDED', 'Ese plan ya venció.');
      await this.end(tx, plan, actorId, reason);
    });
    await this.bookings.recheck(userId);
  }

  async extend(userId: string, planId: string, endsOn: string, reason: string, actorId: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const { user, plan } = await this.live(tx, userId, planId);
      const invalid = (message: string) => fail(400, 'INVALID', message, { fields: { endsOn: message } });
      if (endsOn <= dateOnly(plan.endsOn)) throw invalid(`Elegí una fecha posterior al ${dmy(dateOnly(plan.endsOn))}`);
      if (endsOn < this.today()) throw invalid('Elegí una fecha desde hoy');
      if (plan.base) {
        const next = await tx.plan.findFirst({ where: { userId, base: true, endedAt: null, id: { not: plan.id }, startsOn: { lte: asDate(endsOn) }, endsOn: { gte: plan.startsOn } }, orderBy: { startsOn: 'asc' } });
        if (next) throw invalid(`Se superpone con ${next.name}, que va del ${dmy(dateOnly(next.startsOn))} al ${dmy(dateOnly(next.endsOn))}`);
      }
      await tx.plan.update({ where: { id: plan.id }, data: { endsOn: asDate(endsOn) } });
      await audit(tx, { actorId, action: 'plan.extended', entity: 'User', entityId: userId, before: { endsOn: dateOnly(plan.endsOn) }, after: { email: user.email, planName: plan.name, endsOn }, reason });
    });
  }

  // --- Créditos ---

  /** Suma o resta créditos de un servicio, en el plan vigente que lo incluye y vence último. */
  async adjustCredits(userId: string, input: { serviceId: string; delta: number; reason: string }, actorId: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const user = await this.lock(tx, userId);
      const today = asDate(this.today());
      const items = await tx.planItem.findMany({
        where: { serviceId: input.serviceId, plan: { userId, endedAt: null, startsOn: { lte: today }, endsOn: { gte: today } } },
        include: { plan: true, service: true, moves: { select: { delta: true } } }, orderBy: [{ plan: { endsOn: 'desc' } }, { id: 'desc' }],
      });
      if (!items.length) throw fail(409, 'NO_PLAN', 'No tiene un plan vigente que incluya ese servicio.');
      if (items.some((i) => i.unlimited)) throw fail(409, 'UNLIMITED', 'Su plan ya incluye ese servicio sin límite.');
      const balance = (i: (typeof items)[number]) => i.moves.reduce((n, m) => n + m.delta, 0);
      const item = items.find((i) => balance(i) + input.delta >= 0);
      if (!item) throw fail(409, 'NOT_ENOUGH', `No le podés sacar ${-input.delta}: le quedan ${Math.max(...items.map(balance))}.`);
      await tx.creditMove.create({ data: { planItemId: item.id, delta: input.delta, reason: input.reason, actorId, at: this.clock.now() } });
      await audit(tx, {
        actorId, action: 'credits.adjusted', entity: 'User', entityId: userId, reason: input.reason,
        before: { credits: balance(item) }, after: { email: user.email, service: item.service.name, credits: balance(item) + input.delta },
      });
    });
  }

  // --- Pagos ---

  /** RF-112: el pago manual habilita igual que uno online. El id lo pone quien llama: reenviar el formulario no cobra dos veces. */
  async pay(input: NewPayment, actorId: string): Promise<void> {
    if (input.paidOn > this.today()) throw fail(400, 'INVALID', 'Fecha inválida', { fields: { paidOn: 'La fecha no puede ser futura' } });
    await this.db.$transaction(async (tx) => {
      const { packageId, userId, replace, paidOn, ...payment } = input;
      if (await tx.payment.findUnique({ where: { id: input.id } })) throw this.duplicate();
      const plan = await this.grant(tx, { userId, packageId, replace, source: 'PAYMENT', actorId, reason: 'Pago manual' });
      await tx.payment.create({ data: { ...payment, userId, planId: plan.id, paidOn: asDate(paidOn), createdAt: this.clock.now() } });
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      await audit(tx, {
        actorId, action: 'payment.registered', entity: 'Payment', entityId: input.id,
        after: { email: user.email, planName: plan.name, amount: input.amount, currency: input.currency, method: input.method, paidOn, reference: input.reference },
      });
    }).catch((e: unknown) => {
      if (isUniqueViolation(e)) throw this.duplicate();
      throw e;
    });
    if (input.replace) await this.bookings.recheck(input.userId);
  }

  private duplicate = () => fail(409, 'DUPLICATE', 'Ese pago ya quedó registrado.');

  /** Para corregir un error de carga. No devuelve dinero: el reembolso llega con la pasarela. */
  async voidPayment(id: string, reason: string, actorId: string): Promise<void> {
    const userId = await this.db.$transaction(async (tx) => {
      const p = await tx.payment.findUnique({ where: { id } });
      if (!p) throw fail(404, 'NOT_FOUND', 'No encontramos ese pago.');
      const user = await this.lock(tx, p.userId);
      const { count } = await tx.payment.updateMany({ where: { id, status: 'APPROVED' }, data: { status: 'VOIDED' } });
      if (!count) throw fail(409, 'ALREADY_VOIDED', 'Ese pago ya está anulado.');
      const plan = await tx.plan.findUniqueOrThrow({ where: { id: p.planId } });
      if (!plan.endedAt) await this.end(tx, plan, actorId, reason);
      await audit(tx, {
        actorId, action: 'payment.voided', entity: 'Payment', entityId: id, reason,
        after: { email: user.email, planName: plan.name, amount: p.amount.toFixed(2), currency: p.currency },
      });
      return p.userId;
    });
    await this.bookings.recheck(userId);
  }

  async paymentsCsv(f: PaymentFilter, actorId: string): Promise<string> {
    const { items } = await this.payments(f, true);
    await audit(this.db, { actorId, action: 'payments.exported', entity: 'Payment', entityId: '-', after: { rows: items.length } });
    const method: Record<PaymentMethod, string> = { TRANSFER: 'Transferencia', CASH: 'Efectivo', BARTER: 'Canje' };
    return toCsv([['Fecha', 'Nombre', 'Mail', 'Paquete', 'Método', 'Moneda', 'Monto', 'Estado', 'Referencia'], ...items.map((p) => [
      dmy(p.paidOn), p.user.name, p.user.email, p.packageName, method[p.method], p.currency, p.amount.replace('.', ','),
      p.status === 'APPROVED' ? 'Aprobado' : 'Anulado', p.reference,
    ])]);
  }

  private paymentWhere(f: PaymentFilter): Prisma.PaymentWhereInput {
    const contains = { contains: f.q, mode: 'insensitive' as const };
    return {
      userId: f.userId, status: f.status, method: f.method, currency: f.currency,
      plan: f.packageId ? { packageId: f.packageId } : undefined,
      paidOn: { gte: f.from ? asDate(f.from) : undefined, lte: f.to ? asDate(f.to) : undefined },
      OR: f.q ? [{ user: { email: contains } }, { user: { name: contains } }, { reference: contains }] : undefined,
    };
  }

  async payments(f: PaymentFilter, all = false): Promise<PaymentsPageDto> {
    const where = this.paymentWhere(f);
    const [rows, total, totals] = await Promise.all([
      this.db.payment.findMany({
        where, include: { user: { select: { id: true, email: true, name: true } }, plan: { select: { name: true } } },
        orderBy: [{ paidOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }], ...(all ? {} : { skip: f.page * PAGE, take: PAGE }),
      }),
      this.db.payment.count({ where }),
      this.db.payment.groupBy({ by: ['currency', 'method'], where: { AND: [where, { status: 'APPROVED' }] }, _sum: { amount: true }, orderBy: [{ currency: 'asc' }, { method: 'asc' }] }),
    ]);
    return {
      total,
      totals: totals.map((g) => ({ currency: g.currency, method: g.method, amount: g._sum.amount!.toFixed(2) })),
      items: rows.map((p): PaymentDto => ({
        id: p.id, paidOn: dateOnly(p.paidOn), user: p.user, packageName: p.plan.name, amount: p.amount.toFixed(2), currency: p.currency,
        method: p.method, status: p.status, reference: p.reference,
      })),
    };
  }
}

export const dmy = (iso: string) => iso.split('-').reverse().join('/');
