import { Inject, Injectable } from '@nestjs/common';
import {
  coverLeft, freeUntil, localDate, localTime, pickCover, type AgendaItemDto, type Cover, type MyBookingDto, type UserBookingDto,
} from '@fm/domain';
import { audit } from './audit.js';
import { CONFIG, type Config } from './config.js';
import { asDate, contractInForce, dateOnly } from './contract.js';
import { Clock, Db, type Tx } from './db.js';
import type { Booking, Prisma } from './generated/client.js';
import { fail } from './http.js';
import { LiveService } from './live.service.js';
import { Mailer, type Mail } from './mail.js';

export const eventInclude = { host: { select: { id: true, name: true, email: true } }, service: { select: { id: true, name: true } } } satisfies Prisma.EventInclude;
export type EventRow = Prisma.EventGetPayload<{ include: typeof eventInclude }>;

const OFF = ['SUSPENDED', 'DISABLED'];
export const dm = (day: string) => `${Number(day.slice(8))}/${Number(day.slice(5, 7))}`;
const isDeadlock = (e: unknown) => {
  const { code, message, meta } = e as { code?: string; message?: string; meta?: unknown };
  return code === 'P2034' || `${message} ${JSON.stringify(meta ?? '')}`.includes('40P01');
};

/**
 * Reservas, lista de espera y créditos. Cada cambio bloquea primero el evento y después a la persona:
 * así 50 reservas a la vez no superan el cupo y nadie gasta dos veces el mismo crédito.
 */
@Injectable()
export class BookingsService {
  constructor(private readonly db: Db, private readonly clock: Clock, private readonly mailer: Mailer, private readonly live: LiveService, @Inject(CONFIG) private readonly config: Config) {}

  private today = () => localDate(this.clock.now(), this.config.TIME_ZONE);
  private day = (e: { startsAt: Date }) => localDate(e.startsAt, this.config.TIME_ZONE);
  settings = (tx: Tx = this.db) => tx.setting.findUniqueOrThrow({ where: { id: 1 } });

  /** "jueves 17/12 a las 19:00 (hora de Montevideo)" */
  when(at: Date): string {
    const zone = this.config.TIME_ZONE;
    const weekday = at.toLocaleDateString('es-UY', { weekday: 'long', timeZone: zone });
    return `${weekday} ${dm(localDate(at, zone))} a las ${localTime(at, zone)} (hora de ${zone.split('/').at(-1)!.replaceAll('_', ' ')})`;
  }

  mail = (to: string, subject: string, text: string, path = '/agenda'): Mail => ({ to, subject, text, link: { label: 'Ver mi agenda', url: `${this.config.WEB_URL}${path}` } });

  /** Transacción que manda sus mails recién cuando quedó guardada. Si dos se traban entre sí, reintenta. */
  async run<T>(action: (tx: Tx, mails: Mail[]) => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      const mails: Mail[] = [];
      try {
        const result = await this.db.$transaction((tx) => action(tx, mails));
        if (mails.length) await this.mailer.send(...mails);
        return result;
      } catch (e) {
        if (attempt === 4 || !isDeadlock(e)) throw e;
      }
    }
  }

  async lockEvents(tx: Tx, ids: string[]): Promise<EventRow[]> {
    await tx.$queryRaw`SELECT 1 FROM "Event" WHERE "id" = ANY(${ids}::uuid[]) ORDER BY "id" FOR UPDATE`;
    return tx.event.findMany({ where: { id: { in: ids } }, include: eventInclude, orderBy: { startsAt: 'asc' } });
  }

  async lockEvent(tx: Tx, id: string): Promise<EventRow> {
    const [e] = await this.lockEvents(tx, [id]);
    if (!e) throw fail(404, 'NOT_FOUND', 'No encontramos esa clase.');
    return e;
  }

  async lockUsers(tx: Tx, ...ids: string[]): Promise<void> {
    await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ANY(${ids}::uuid[]) ORDER BY "id" FOR UPDATE`;
  }

  // --- Con qué se cubre ---

  async covers(tx: Tx, userId: string): Promise<Cover[]> {
    const today = this.today();
    const items = await tx.planItem.findMany({
      where: { plan: { userId, endedAt: null, endsOn: { gte: asDate(today) } } }, include: { plan: true, moves: { select: { delta: true } } },
    });
    const covers = items.map((i): Cover => ({
      kind: 'PLAN', id: i.id, serviceId: i.serviceId, from: dateOnly(i.plan.startsOn), to: dateOnly(i.plan.endsOn),
      left: i.unlimited ? null : i.moves.reduce((n, m) => n + m.delta, 0),
    }));
    const a = await tx.assignment.findFirst({ where: { userId, endedAt: null }, include: { company: { include: { contract: { include: { items: true } } } } } });
    const contract = a?.company.contract;
    if (!a || !contract) return covers;
    const used = contract.items.some((i) => i.quantity !== null) ? await tx.booking.findMany({
      where: { assignmentId: a.id, day: { gte: asDate(`${today.slice(0, 7)}-01`) }, OR: [{ status: 'BOOKED' }, { status: 'CANCELED', refunded: false }] },
      select: { day: true, event: { select: { serviceId: true } } },
    }) : [];
    for (const i of contract.items) {
      const usedByMonth: Record<string, number> = {};
      for (const b of used.filter((x) => x.event.serviceId === i.serviceId)) {
        const month = dateOnly(b.day).slice(0, 7);
        usedByMonth[month] = (usedByMonth[month] ?? 0) + 1;
      }
      covers.push({
        kind: 'COMPANY', id: a.id, serviceId: i.serviceId, from: dateOnly(contract.startsOn),
        to: contract.endsOn && !contract.autoRenew ? dateOnly(contract.endsOn) : null, quantity: i.quantity, usedByMonth,
      });
    }
    return covers;
  }

  /** Marca la reserva como tomada y descuenta, si lo que la cubre tiene un saldo. */
  private async take(tx: Tx, e: EventRow, b: { id: string }, cover: Cover | null, actorId: string | null): Promise<void> {
    const day = this.day(e);
    await tx.booking.update({
      where: { id: b.id },
      data: { status: 'BOOKED', day: asDate(day), planItemId: cover?.kind === 'PLAN' ? cover.id : null, assignmentId: cover?.kind === 'COMPANY' ? cover.id : null },
    });
    if (cover?.kind === 'PLAN' && cover.left !== null) {
      await tx.creditMove.create({ data: { planItemId: cover.id, delta: -1, reason: `Reserva: ${e.title}, ${dm(day)}`, bookingId: b.id, actorId, at: this.clock.now() } });
    }
  }

  /** Devuelve lo que se haya descontado por esta reserva. */
  private async giveBack(tx: Tx, e: EventRow, b: Booking, reason: string): Promise<void> {
    const moves = await tx.creditMove.groupBy({ by: ['planItemId'], where: { bookingId: b.id }, _sum: { delta: true } });
    for (const m of moves) {
      const delta = -(m._sum.delta ?? 0);
      if (delta > 0) await tx.creditMove.create({ data: { planItemId: m.planItemId, delta, reason: `${reason}: ${e.title}, ${dm(dateOnly(b.day))}`, bookingId: b.id, at: this.clock.now() } });
    }
  }

  async release(tx: Tx, e: EventRow, b: Booking, refund: boolean, reason = 'Reserva cancelada'): Promise<void> {
    if (refund && b.status === 'BOOKED') await this.giveBack(tx, e, b, reason);
    await tx.booking.update({ where: { id: b.id }, data: { status: 'CANCELED', canceledAt: this.clock.now(), refunded: refund || b.status === 'WAITING' } });
  }

  private booked = (tx: Tx, eventId: string) => tx.booking.count({ where: { eventId, status: 'BOOKED' } });
  private active = (tx: Tx, eventId: string, userId: string) => tx.booking.findFirst({ where: { eventId, userId, status: { not: 'CANCELED' } } });

  /** Otra reserva de la misma persona a esa hora. */
  private clash = (tx: Tx, e: EventRow, userId: string) => tx.booking.findFirst({
    where: { userId, status: 'BOOKED', eventId: { not: e.id }, event: { status: { not: 'CANCELED' }, startsAt: { lt: e.endsAt }, endsAt: { gt: e.startsAt } } },
    include: { event: { select: { title: true } } },
  });

  private inCompany = async (tx: Tx, e: EventRow, userId: string) =>
    !e.companyId || !!(await tx.assignment.findFirst({ where: { userId, companyId: e.companyId, endedAt: null } }));

  // --- Reservar ---

  /**
   * Reserva dentro de una transacción que ya bloqueó el evento y a la persona. Sin lugar, queda en lista de espera:
   * ahí todavía no gasta nada.
   */
  async place(tx: Tx, e: EventRow, userId: string, actorId: string): Promise<{ status: 'BOOKED' | 'WAITING'; email: string }> {
    const self = userId === actorId;
    const user = await tx.user.findFirst({ where: { id: userId, roles: { some: { role: 'STUDENT' } } } });
    if (!user) throw fail(404, 'NOT_FOUND', 'No encontramos a esa persona.');
    if (OFF.includes(user.status)) throw fail(409, 'ACCOUNT_DISABLED', 'La cuenta no está habilitada.');
    if (!(await this.inCompany(tx, e, userId))) throw self ? fail(404, 'NOT_FOUND', 'No encontramos esa clase.') : fail(409, 'OTHER_COMPANY', 'La clase es exclusiva para una empresa y esa persona no es parte.');
    if (await this.active(tx, e.id, userId)) throw fail(409, 'ALREADY_BOOKED', self ? 'Ya estás en esta clase.' : 'Ya está en esta clase.');
    const other = await this.clash(tx, e, userId);
    if (other) throw fail(409, 'CLASH', `${self ? 'Ya tenés' : 'Ya tiene'} ${other.event.title} a esa hora.`);

    let cover: Cover | null = null;
    if (e.serviceId) {
      const r = pickCover(await this.covers(tx, userId), e.serviceId, this.day(e));
      if (r.reason === 'NO_CREDITS') throw fail(409, 'NO_CREDITS', `${self ? 'No te quedan' : 'No le quedan'} créditos de ${e.service!.name}.`);
      if (r.reason === 'NO_PLAN') throw fail(409, 'NO_PLAN', `${self ? 'Tu plan' : 'Su plan'} no incluye ${e.service!.name} para ese día.`);
      cover = r.cover;
    }
    const full = (await this.booked(tx, e.id)) >= e.capacity;
    const b = await tx.booking.create({ data: { eventId: e.id, userId, status: 'WAITING', day: asDate(this.day(e)), createdAt: this.clock.now() } });
    if (!full) await this.take(tx, e, b, cover, self ? null : actorId);
    return { status: full ? 'WAITING' : 'BOOKED', email: user.email };
  }

  async book(userId: string, eventId: string, actorId: string): Promise<{ status: 'BOOKED' | 'WAITING' }> {
    return this.run(async (tx, mails) => {
      const e = await this.lockEvent(tx, eventId);
      if (e.kind !== 'CLASS' || e.status !== 'SCHEDULED') throw fail(409, 'NOT_OPEN', 'Esta clase no está abierta para reservar.');
      if (e.startsAt <= this.clock.now()) throw fail(409, 'STARTED', 'La clase ya empezó.');
      await this.lockUsers(tx, userId);
      const { status, email } = await this.place(tx, e, userId, actorId);
      if (userId !== actorId) {
        await audit(tx, { actorId, action: 'booking.created', entity: 'Event', entityId: e.id, after: { email, name: e.title, startsAt: e.startsAt.toISOString() } });
        mails.push(this.mail(email, `Te anotamos en ${e.title}`, `${status === 'BOOKED' ? 'Tenés tu lugar' : 'Estás en la lista de espera'} en ${e.title}, el ${this.when(e.startsAt)}.`));
      }
      return { status };
    });
  }

  /** Quien está en la espera toma un lugar que se liberó después del límite. */
  async claim(userId: string, eventId: string): Promise<void> {
    await this.run(async (tx) => {
      const e = await this.lockEvent(tx, eventId);
      await this.lockUsers(tx, userId);
      const b = await this.active(tx, eventId, userId);
      if (b?.status !== 'WAITING' || e.status !== 'SCHEDULED') throw fail(404, 'NOT_FOUND', 'No estás en la lista de espera de esta clase.');
      if (e.startsAt <= this.clock.now()) throw fail(409, 'STARTED', 'La clase ya empezó.');
      if ((await this.booked(tx, e.id)) >= e.capacity) throw fail(409, 'FULL', 'Ese lugar ya se ocupó. Seguís en la lista de espera.');
      await this.release(tx, e, b, true);
      await this.place(tx, e, userId, userId);
    });
  }

  // --- Cancelar y lista de espera ---

  /** Después de un cambio de horario, quien ya había reservado cancela sin perder el crédito. */
  private refundable = (e: { status: string; startsAt: Date; movedAt: Date | null }, b: { createdAt: Date; status: string }, cancelHours: number) =>
    e.status === 'REQUESTED' || b.status === 'WAITING' || this.clock.now() <= freeUntil(e.startsAt, cancelHours) || (e.movedAt !== null && b.createdAt < e.movedAt);

  async cancelMine(userId: string, eventId: string): Promise<{ refunded: boolean }> {
    const result = await this.run(async (tx, mails) => {
      const e = await this.lockEvent(tx, eventId);
      await this.lockUsers(tx, userId);
      const b = await this.active(tx, eventId, userId);
      if (!b || e.status === 'CANCELED') throw fail(404, 'NOT_FOUND', 'No tenés una reserva en esta clase.');
      if (e.startsAt <= this.clock.now()) throw fail(409, 'STARTED', 'La clase ya empezó.');
      const refunded = this.refundable(e, b, (await this.settings(tx)).cancelHours);
      await this.release(tx, e, b, refunded);
      if (e.kind !== 'CLASS') {
        await this.close(tx, e, 'La canceló el alumno');
        mails.push(this.mail(e.host.email, `Se canceló: ${e.title}`, `Se canceló ${e.title}, del ${this.when(e.startsAt)}. Ese horario te quedó libre.`, '/profesor'));
      } else if (b.status === 'BOOKED') await this.promote(tx, e, mails);
      return { refunded };
    });
    await this.live.recheck(userId);
    return result;
  }

  private close = (tx: Tx, e: EventRow, reason: string) => tx.event.update({ where: { id: e.id }, data: { status: 'CANCELED', canceledReason: reason } });

  /** Lo que nadie confirmó a tiempo se cancela, para no retener el crédito ni el horario. */
  async expireRequests(): Promise<void> {
    const rows = await this.db.event.findMany({ where: { status: 'REQUESTED', startsAt: { lte: this.clock.now() } }, select: { id: true } });
    for (const { id } of rows) {
      await this.run(async (tx) => {
        const e = await this.lockEvent(tx, id);
        if (e.status !== 'REQUESTED') return;
        const active = await tx.booking.findMany({ where: { eventId: id, status: { not: 'CANCELED' } } });
        await this.lockUsers(tx, ...active.map((b) => b.userId));
        for (const b of active) await this.release(tx, e, b, true, 'Sin confirmar');
        await this.close(tx, e, 'Nadie la confirmó a tiempo');
      });
    }
  }

  /** El equipo saca a alguien de la clase: siempre devuelve. */
  async remove(eventId: string, bookingId: string, reason: string, actorId: string): Promise<void> {
    const userId = await this.run(async (tx, mails) => {
      const e = await this.lockEvent(tx, eventId);
      const b = await tx.booking.findFirst({ where: { id: bookingId, eventId, status: { not: 'CANCELED' } }, include: { user: true } });
      if (!b) throw fail(404, 'NOT_FOUND', 'Esa persona ya no está en la clase.');
      if (e.kind !== 'CLASS') throw fail(409, 'CANCEL_EVENT', 'Es una sesión de a dos: cancelala completa.');
      await this.lockUsers(tx, b.userId);
      await this.release(tx, e, b, true);
      await audit(tx, { actorId, action: 'booking.removed', entity: 'Event', entityId: e.id, after: { email: b.user.email, name: e.title, startsAt: e.startsAt.toISOString() }, reason });
      if (e.startsAt > this.clock.now()) {
        mails.push(this.mail(b.user.email, `Cancelamos tu lugar en ${e.title}`, `Ya no estás en ${e.title}, del ${this.when(e.startsAt)}. Si habías usado un crédito, te lo devolvimos.`));
        if (b.status === 'BOOKED') await this.promote(tx, e, mails);
      }
      return b.userId;
    });
    await this.live.recheck(userId);
  }

  /**
   * Da los lugares libres a quien espera, por orden de llegada. Pasado el límite para cancelar gratis ya no asigna solo,
   * porque gastaría el crédito de alguien que quizás no se entera: avisa a todos y el lugar es de quien lo reserve.
   */
  async promote(tx: Tx, e: EventRow, mails: Mail[]): Promise<void> {
    const now = this.clock.now();
    if (e.kind !== 'CLASS' || e.status !== 'SCHEDULED' || e.startsAt <= now) return;
    let free = e.capacity - (await this.booked(tx, e.id));
    if (free <= 0) return;
    const waiting = await tx.booking.findMany({ where: { eventId: e.id, status: 'WAITING' }, include: { user: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    if (now > freeUntil(e.startsAt, (await this.settings(tx)).cancelHours)) {
      mails.push(...waiting.map((w) => this.mail(w.user.email, `Hay un lugar en ${e.title}`, `Se liberó un lugar en ${e.title}, el ${this.when(e.startsAt)}. Es de quien lo reserve primero.`)));
      return;
    }
    for (const w of waiting) {
      if (!free) break;
      await this.lockUsers(tx, w.userId);
      // Quien ahora no puede sigue esperando: si se libera otro lugar más adelante, quizás sí.
      if (OFF.includes(w.user.status) || await this.clash(tx, e, w.userId)) continue;
      const { cover } = pickCover(await this.covers(tx, w.userId), e.serviceId!, this.day(e));
      if (!cover) continue;
      await this.take(tx, e, w, cover, null);
      free--;
      mails.push(this.mail(w.user.email, `Tenés lugar en ${e.title}`, `Se liberó un lugar y es tuyo: ${e.title}, el ${this.when(e.startsAt)}. Si no podés ir, cancelá para dárselo a otra persona.`));
    }
  }

  // --- Cuando cambia el acceso de la persona ---

  /**
   * Revisa las reservas futuras después de cancelar un plan, suspender a la persona o sacarla de su empresa.
   * Las que perdieron su cobertura pasan a otro plan, si lo hay; si no, se cancelan y el lugar queda libre.
   */
  async recheck(userId: string): Promise<void> {
    await this.live.recheck(userId);
    const rows = await this.db.booking.findMany({
      where: { userId, status: { not: 'CANCELED' }, event: { startsAt: { gt: this.clock.now() }, status: { not: 'CANCELED' } } },
      select: { eventId: true }, orderBy: { event: { startsAt: 'asc' } },
    });
    for (const { eventId } of rows) await this.run((tx, mails) => this.recheckOne(tx, mails, userId, eventId));
  }

  private async recheckOne(tx: Tx, mails: Mail[], userId: string, eventId: string): Promise<void> {
    const e = await this.lockEvent(tx, eventId);
    await this.lockUsers(tx, userId);
    const b = await tx.booking.findFirst({
      where: { eventId, userId, status: { not: 'CANCELED' } },
      include: { user: true, planItem: { include: { plan: true } }, assignment: { include: { company: { include: { contract: { include: { items: true } } } } } } },
    });
    if (!b) return;
    const day = dateOnly(b.day);
    const enabled = !OFF.includes(b.user.status) && (await this.inCompany(tx, e, userId));
    const plan = b.planItem?.plan;
    const contract = b.assignment?.endedAt === null ? b.assignment.company.contract : null;
    const covered = !e.serviceId
      || (plan && !plan.endedAt && dateOnly(plan.startsOn) <= day && day <= dateOnly(plan.endsOn))
      || (contract && contractInForce(contract, day) && contract.items.some((i) => i.serviceId === e.serviceId));
    if (enabled && covered) return;

    const next = enabled ? pickCover(await this.covers(tx, userId), e.serviceId!, day) : null;
    if (b.status === 'WAITING' && next && next.reason !== 'NO_PLAN') return;
    if (b.status === 'BOOKED' && next?.cover) {
      await this.giveBack(tx, e, b, 'Cambio de plan');
      await this.take(tx, e, b, next.cover, null);
      return;
    }
    await this.release(tx, e, b, true);
    mails.push(this.mail(b.user.email, `Cancelamos tu reserva de ${e.title}`, `Tu reserva de ${e.title}, del ${this.when(e.startsAt)}, se canceló porque ya no tenés un plan que la incluya.`));
    if (e.kind !== 'CLASS') await this.close(tx, e, 'La persona ya no tiene acceso');
    else if (b.status === 'BOOKED') await this.promote(tx, e, mails);
  }

  // --- Lo que ve el alumno ---

  async agenda(userId: string, from: Date, to: Date): Promise<AgendaItemDto[]> {
    const now = this.clock.now();
    const assignment = await this.db.assignment.findFirst({ where: { userId, endedAt: null } });
    const events = await this.db.event.findMany({
      where: {
        kind: 'CLASS', status: 'SCHEDULED', startsAt: { gte: from, lt: to }, endsAt: { gt: now },
        OR: [{ companyId: null }, ...(assignment ? [{ companyId: assignment.companyId }] : [])],
      },
      include: { service: true, host: { select: { name: true, teacher: { select: { bio: true } } } }, bookings: { where: { userId, status: { not: 'CANCELED' } } } },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    });
    const [counts, covers, { cancelHours }] = await Promise.all([this.counts(events.map((e) => e.id)), this.covers(this.db, userId), this.settings()]);
    return events.map((e): AgendaItemDto => {
      const { cover, reason } = pickCover(covers, e.serviceId!, this.day(e));
      const n = counts(e.id);
      return {
        id: e.id, title: e.title, description: e.description, discipline: e.discipline, difficulty: e.difficulty, equipment: e.equipment, serviceName: e.service!.name,
        teacher: { name: e.host.name ?? 'Profesor', bio: e.host.teacher?.bio ?? null }, startsAt: e.startsAt.toISOString(), endsAt: e.endsAt.toISOString(),
        capacity: e.capacity, free: Math.max(0, e.capacity - n.booked), waiting: n.waiting, forCompany: e.companyId !== null,
        mine: (e.bookings[0]?.status as 'BOOKED' | 'WAITING' | undefined) ?? null, cover: { reason, left: cover && coverLeft(cover, this.day(e)) },
        freeUntil: freeUntil(e.startsAt, cancelHours).toISOString(),
      };
    });
  }

  async counts(ids: string[]): Promise<(id: string) => { booked: number; waiting: number }> {
    const rows = await this.db.booking.groupBy({ by: ['eventId', 'status'], where: { eventId: { in: ids }, status: { not: 'CANCELED' } }, _count: { _all: true } });
    const of = (id: string, status: string) => rows.find((r) => r.eventId === id && r.status === status)?._count._all ?? 0;
    return (id) => ({ booked: of(id, 'BOOKED'), waiting: of(id, 'WAITING') });
  }

  async mine(userId: string): Promise<MyBookingDto[]> {
    await this.expireRequests();
    const { cancelHours } = await this.settings();
    const rows = await this.db.booking.findMany({
      where: { userId, status: { not: 'CANCELED' }, event: { status: { not: 'CANCELED' }, endsAt: { gt: this.clock.now() } } },
      include: { event: { include: { host: { select: { name: true } } } }, planItem: true }, orderBy: { event: { startsAt: 'asc' } },
    });
    const position = async (b: Booking) => 1 + (await this.db.booking.count({
      where: { eventId: b.eventId, status: 'WAITING', OR: [{ createdAt: { lt: b.createdAt } }, { createdAt: b.createdAt, id: { lt: b.id } }] },
    }));
    return Promise.all(rows.map(async (b): Promise<MyBookingDto> => ({
      id: b.id, eventId: b.eventId, kind: b.event.kind, title: b.event.title, teacher: b.event.host.name ?? 'Profesor',
      startsAt: b.event.startsAt.toISOString(), endsAt: b.event.endsAt.toISOString(),
      status: b.event.status === 'REQUESTED' ? 'REQUESTED' : b.status as 'BOOKED' | 'WAITING', position: b.status === 'WAITING' ? await position(b) : null,
      refundable: this.refundable(b.event, b, cancelHours), usesCredit: !!b.planItem && !b.planItem.unlimited,
    })));
  }

  async history(userId: string): Promise<UserBookingDto[]> {
    const rows = await this.db.booking.findMany({ where: { userId }, include: { event: { select: { title: true, startsAt: true } } }, orderBy: { event: { startsAt: 'desc' } }, take: 50 });
    return rows.map((b) => ({ id: b.id, title: b.event.title, startsAt: b.event.startsAt.toISOString(), status: b.status, attended: b.attended }));
  }

  /** RF-19: para agregar la clase al calendario del teléfono. */
  async calendar(userId: string, bookingId: string): Promise<string> {
    const b = await this.db.booking.findFirst({ where: { id: bookingId, userId, status: 'BOOKED', event: { status: 'SCHEDULED' } }, include: { event: { include: { host: true } } } });
    if (!b) throw fail(404, 'NOT_FOUND', 'No encontramos esa reserva.');
    const stamp = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, '');
    const text = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');
    return [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//FitnessMode//ES', 'BEGIN:VEVENT', `UID:${b.id}@fitnessmode`, `DTSTAMP:${stamp(this.clock.now())}`,
      `DTSTART:${stamp(b.event.startsAt)}`, `DTEND:${stamp(b.event.endsAt)}`, `SUMMARY:${text(b.event.title)}`,
      `DESCRIPTION:${text(`Con ${b.event.host.name ?? 'FitnessMode'}. ${this.config.WEB_URL}/agenda`)}`,
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:-PT15M', `DESCRIPTION:${text(b.event.title)}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', '',
    ].join('\r\n');
  }
}
