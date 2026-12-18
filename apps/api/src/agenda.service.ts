import { Inject, Injectable } from '@nestjs/common';
import {
  addDays, addMinutes, freeSlots, instant, isAvailable, localDate, localTime, pickCover, toCsv, weeklyDays, type AgendaOptionsDto, type ContactStage, type Difficulty,
  type EventBookingDto, type EventDetailDto, type EventDto, type EventKind, type EventStatus, type HostDto, type Scope, type SessionOptionDto, type SettingsDto, type Span,
} from '@fm/domain';
import { randomUUID } from 'node:crypto';
import { audit } from './audit.js';
import { BookingsService, dm, eventInclude, type EventRow } from './bookings.service.js';
import { CONFIG, type Config } from './config.js';
import { ContactsService } from './contacts.service.js';
import { dateOnly } from './contract.js';
import { Clock, Db, type Tx } from './db.js';
import type { Prisma, Teacher } from './generated/client.js';
import { fail } from './http.js';
import { LiveService } from './live.service.js';
import type { Mail } from './mail.js';

export interface Details {
  title: string | null;
  description: string | null;
  discipline: string | null;
  difficulty: Difficulty;
  equipment: string | null;
  hostId: string;
  day: string;
  time: string;
  minutes: number;
  capacity: number | null;
  /** Si no viene: al crear, sí; al editar, queda como estaba. */
  studentCameras?: boolean;
  /** Si no viene: al crear, no; al editar, queda como estaba. */
  videoSaver?: boolean;
}
/** Qué hacer con los días en que el profesor no está disponible. Nunca se permite superponer dos clases. */
export type OnConflict = 'FAIL' | 'FORCE' | 'SKIP';
export interface NewEvent extends Details {
  kind: EventKind;
  serviceId: string | null;
  companyId: string | null;
  userId: string | null;
  contactId: string | null;
  weekdays: number[];
  until: string | null;
  onConflict: OnConflict;
}
export interface AgendaFilter {
  from: string;
  to: string;
  hostId?: string;
  kind?: EventKind;
  discipline?: string;
  status?: EventStatus;
}
/** Quién mira: el profesor solo ve y toca lo suyo. */
export interface Viewer {
  userId: string;
  teacher: boolean;
}

const listInclude = {
  ...eventInclude, company: { select: { id: true, name: true } }, contact: { select: { id: true, name: true, email: true } },
  bookings: { where: { event: { kind: { not: 'CLASS' } } }, include: { user: { select: { id: true, name: true, email: true } } }, orderBy: { id: 'desc' }, take: 1 },
} satisfies Prisma.EventInclude;
type ListRow = Prisma.EventGetPayload<{ include: typeof listInclude }>;
type TeacherRow = Teacher & { services: { serviceId: string }[] };

const MAX_SERIES_DAYS = 183;
const KIND: Record<EventKind, string> = { CLASS: 'Clase', ONE_ON_ONE: 'Sesión 1:1', CALL: 'Llamada' };
const same = (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base' }) === 0;
const field = (name: string, message: string) => fail(400, 'INVALID', message, { fields: { [name]: message } });
const qualifies = (t: TeacherRow, e: { serviceId: string | null; discipline: string | null }) =>
  (!e.serviceId || t.services.some((s) => s.serviceId === e.serviceId)) && (!e.discipline || !t.disciplines.length || t.disciplines.some((d) => same(d, e.discipline!)));

/** La grilla: clases, sesiones 1:1 y llamadas. Quién reserva y con qué crédito lo resuelve BookingsService. */
@Injectable()
export class AgendaService {
  constructor(
    private readonly db: Db, private readonly clock: Clock, private readonly bookings: BookingsService, private readonly contacts: ContactsService, private readonly live: LiveService,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  private get zone() { return this.config.TIME_ZONE; }
  private today = () => localDate(this.clock.now(), this.zone);

  // --- Lectura ---

  private range = (from: string, to: string): Prisma.EventWhereInput => ({ startsAt: { gte: instant(from, '00:00', this.zone), lt: instant(addDays(to, 1), '00:00', this.zone) } });

  private async toDtos(where: Prisma.EventWhereInput, viewer: Viewer, take?: number): Promise<EventDto[]> {
    const rows = await this.db.event.findMany({ where, include: listInclude, orderBy: [{ startsAt: 'asc' }, { id: 'asc' }], take });
    const [counts, offers] = await Promise.all([
      this.bookings.counts(rows.map((e) => e.id)),
      this.db.user.findMany({ where: { id: { in: rows.flatMap((e) => e.offers) } }, select: { id: true, name: true, email: true } }),
    ]);
    const person = (u: { id: string; name: string | null; email: string }) => ({ id: u.id, name: u.name ?? (viewer.teacher ? 'Sin nombre' : u.email) });
    return rows.map((e: ListRow): EventDto => ({
      id: e.id, kind: e.kind, status: e.status, title: e.title, description: e.description, discipline: e.discipline, difficulty: e.difficulty, equipment: e.equipment,
      service: e.service, host: person(e.host), startsAt: e.startsAt.toISOString(), endsAt: e.endsAt.toISOString(), capacity: e.capacity, studentCameras: e.studentCameras, videoSaver: e.videoSaver, ...counts(e.id), seriesId: e.seriesId,
      company: e.company, contact: e.contact && { id: e.contact.id, name: e.contact.name }, participant: e.bookings[0] ? person(e.bookings[0].user) : null,
      replacement: e.replacementReason === null ? null : { reason: e.replacementReason, offers: offers.filter((u) => e.offers.includes(u.id)).map(person) },
      outcome: e.outcome, canceledReason: e.canceledReason,
    }));
  }

  async list(f: AgendaFilter, viewer: Viewer): Promise<EventDto[]> {
    if (addDays(f.from, 100) < f.to) throw fail(400, 'INVALID', 'Elegí hasta 100 días por vez.');
    await this.bookings.expireRequests();
    return this.toDtos({
      ...this.range(f.from, f.to), hostId: viewer.teacher ? viewer.userId : f.hostId, kind: f.kind, status: f.status,
      discipline: f.discipline ? { equals: f.discipline, mode: 'insensitive' } : undefined,
    }, viewer);
  }

  async dashboard(viewer: Viewer): Promise<{ today: EventDto[]; toReview: EventDto[] }> {
    await this.bookings.expireRequests();
    const today = this.today();
    const [events, toReview] = await Promise.all([
      this.toDtos({ ...this.range(today, today), status: 'SCHEDULED' }, viewer),
      this.toDtos({ startsAt: { gt: this.clock.now() }, OR: [{ status: 'REQUESTED' }, { status: 'SCHEDULED', replacementReason: { not: null } }] }, viewer, 50),
    ]);
    return { today: events, toReview };
  }

  async exportCsv(f: AgendaFilter, viewer: Viewer): Promise<string> {
    const status: Record<EventStatus, string> = { REQUESTED: 'Por confirmar', SCHEDULED: 'Programada', CANCELED: 'Cancelada' };
    return toCsv([['Fecha', 'Inicio', 'Fin', 'Tipo', 'Nombre', 'Disciplina', 'A cargo de', 'Participante', 'Estado', 'Inscriptos', 'Cupo', 'En espera'], ...(await this.list(f, viewer)).map((e) => {
      const [start, end] = [new Date(e.startsAt), new Date(e.endsAt)];
      const group = e.kind === 'CLASS';
      return [
        localDate(start, this.zone).split('-').reverse().join('/'), localTime(start, this.zone), localTime(end, this.zone), KIND[e.kind], e.title, e.discipline, e.host.name,
        e.participant?.name ?? e.contact?.name, status[e.status], group ? e.booked : '', group ? e.capacity : '', group ? e.waiting : '',
      ].map((v) => (v == null ? null : String(v)));
    })]);
  }

  async get(id: string, viewer: Viewer): Promise<EventDetailDto> {
    const [event] = await this.toDtos({ id, hostId: viewer.teacher ? viewer.userId : undefined }, viewer);
    if (!event) throw fail(404, 'NOT_FOUND', 'No encontramos esa clase.');
    const rows = await this.db.booking.findMany({
      where: { eventId: id, status: viewer.teacher ? { not: 'CANCELED' } : undefined }, include: { user: { select: { id: true, name: true, email: true } } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return {
      ...event, bookings: rows.map((b): EventBookingDto => ({
        id: b.id, user: { id: b.user.id, name: b.user.name ?? (viewer.teacher ? 'Sin nombre' : b.user.email) }, email: viewer.teacher ? null : b.user.email,
        status: b.status, attended: b.attended, refunded: b.refunded, createdAt: b.createdAt.toISOString(),
      })),
    };
  }

  async options(): Promise<AgendaOptionsDto> {
    const [teachers, staff, services, companies] = await Promise.all([
      this.db.teacher.findMany({ where: { active: true }, include: { user: true, services: true } }),
      this.db.user.findMany({ where: { status: 'ENABLED', roles: { some: { role: { in: ['ADMIN', 'SUPPORT'] } } } } }),
      this.db.service.findMany({ where: { active: true, kind: { not: 'ON_DEMAND' } }, omit: { createdAt: true }, orderBy: { name: 'asc' } }),
      this.db.company.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    ]);
    const hosts: HostDto[] = teachers.map((t) => ({ id: t.userId, name: t.user.name ?? t.user.email, teacher: true, serviceIds: t.services.map((s) => s.serviceId), disciplines: t.disciplines }));
    for (const u of staff) if (!hosts.some((h) => h.id === u.id)) hosts.push({ id: u.id, name: u.name ?? u.email, teacher: false, serviceIds: [], disciplines: [] });
    return { hosts: hosts.sort((a, b) => a.name.localeCompare(b.name)), services, companies };
  }

  // --- Quién la da y cuándo puede ---

  private async checkHost(tx: Tx, e: { kind: EventKind; serviceId: string | null; discipline: string | null; hostId: string }): Promise<void> {
    const t = await tx.teacher.findUnique({ where: { userId: e.hostId }, include: { services: true } });
    if (t?.active && (e.kind === 'CALL' || qualifies(t, e))) return;
    if (e.kind === 'CALL' && await tx.userRole.findFirst({ where: { userId: e.hostId, role: { in: ['ADMIN', 'SUPPORT'] } } })) return;
    throw field('hostId', t?.active ? 'No está habilitado para dar ese servicio o esa disciplina' : 'Elegí a un profesor activo');
  }

  /**
   * RF-35. Con la persona bloqueada, para que dos altas a la vez no se superpongan.
   * Devuelve los horarios que se pueden usar; los otros cortan o se saltean, según `onConflict`.
   */
  private async usable<T extends Span>(tx: Tx, hostId: string, spans: T[], onConflict: OnConflict, except: string[] = []): Promise<T[]> {
    await this.bookings.lockUsers(tx, hostId);
    const t = await tx.teacher.findUnique({ where: { userId: hostId }, include: { availability: true, timeOff: true } });
    const busy = await tx.event.findMany({
      where: { hostId, status: { not: 'CANCELED' }, id: { notIn: except }, startsAt: { lt: new Date(Math.max(...spans.map((s) => +s.endsAt))) }, endsAt: { gt: new Date(Math.min(...spans.map((s) => +s.startsAt))) } },
      orderBy: { startsAt: 'asc' },
    });
    const off = t?.timeOff.map((x) => ({ startsOn: dateOnly(x.startsOn), endsOn: dateOnly(x.endsOn) })) ?? [];
    const clash = (s: Span) => busy.find((b) => b.startsAt < s.endsAt && b.endsAt > s.startsAt);
    const away = (s: Span) => isAvailable(s, t?.availability ?? [], off, this.zone) === false;
    const days = (xs: Span[]) => [...xs.slice(0, 5).map((s) => dm(localDate(s.startsAt, this.zone))), ...(xs.length > 5 ? [`y ${xs.length - 5} más`] : [])].join(', ');

    if (onConflict === 'SKIP') {
      const ok = spans.filter((s) => !clash(s) && !away(s));
      if (!ok.length) throw fail(409, 'NO_DAYS', 'No queda ningún día libre en ese horario.');
      return ok;
    }
    const clashes = spans.filter(clash);
    if (clashes.length) {
      const first = clash(clashes[0]!)!;
      throw fail(409, 'HOST_BUSY', spans.length === 1
        ? `Ya tiene ${first.title} de ${localTime(first.startsAt, this.zone)} a ${localTime(first.endsAt, this.zone)}.`
        : `Ya tiene otra clase en ese horario: ${days(clashes)}.`);
    }
    const aways = spans.filter(away);
    if (aways.length && onConflict !== 'FORCE') throw fail(409, 'HOST_AWAY', spans.length === 1 ? 'Está fuera de su horario disponible.' : `Está fuera de su horario disponible: ${days(aways)}.`);
    return spans;
  }

  private span(day: string, time: string, minutes: number): Span {
    const startsAt = instant(day, time, this.zone);
    if (startsAt <= this.clock.now()) throw field(day < this.today() ? 'day' : 'time', 'Elegí un horario futuro');
    return { startsAt, endsAt: addMinutes(startsAt, minutes) };
  }

  // --- Crear ---

  /** Lo que crea un profesor queda a confirmar: el equipo publica la grilla final. */
  async create(input: NewEvent, viewer: Viewer): Promise<{ id: string; count: number }> {
    if (viewer.teacher && (input.kind !== 'CLASS' || input.hostId !== viewer.userId)) throw fail(403, 'FORBIDDEN', 'No tenés permiso para hacer esto.');
    const { kind, weekdays, until, day } = input;
    const repeats = kind === 'CLASS' && weekdays.length > 0;
    if (repeats && (!until || until < day)) throw field('until', 'Elegí hasta cuándo se repite');
    if (repeats && addDays(day, MAX_SERIES_DAYS) < until!) throw field('until', 'Hasta seis meses por vez');
    const days = repeats ? weeklyDays(day, weekdays, until!) : [day];
    if (!days.length) throw field('until', 'No hay ningún día elegido entre esas fechas');

    return this.bookings.run(async (tx, mails) => {
      const service = input.serviceId ? await tx.service.findUnique({ where: { id: input.serviceId } }) : null;
      if (kind !== 'CALL' && (!service?.active || service.kind !== (kind === 'CLASS' ? 'GROUP_LIVE' : 'ONE_ON_ONE'))) throw field('serviceId', 'Elegí un servicio');
      if (kind === 'ONE_ON_ONE' && !input.userId) throw field('userId', 'Elegí con quién es');
      if (kind === 'CALL' && !input.userId === !input.contactId) throw field('userId', 'Elegí con quién es');
      const data = {
        kind, serviceId: service?.id ?? null, hostId: input.hostId, discipline: input.discipline, title: input.title ?? service?.name ?? 'Llamada', description: input.description,
        difficulty: input.difficulty, equipment: input.equipment, capacity: kind === 'CLASS' ? input.capacity ?? service?.capacity ?? 20 : 1,
        studentCameras: input.studentCameras ?? true, videoSaver: input.videoSaver ?? false,
        status: viewer.teacher ? 'REQUESTED' as const : 'SCHEDULED' as const, companyId: kind === 'CLASS' && !viewer.teacher ? input.companyId : null,
        contactId: kind === 'CALL' ? input.contactId : null, createdAt: this.clock.now(),
      };
      await this.checkHost(tx, data);
      const spans = await this.usable(tx, input.hostId, days.map((d) => this.span(d, input.time, input.minutes)), input.onConflict);
      const rows = spans.map((s) => ({ ...data, ...s, id: randomUUID(), seriesId: null as string | null }));
      if (repeats) for (const r of rows) r.seriesId = rows[0]!.id;
      await tx.event.createMany({ data: rows });
      const id = rows[0]!.id;
      await audit(tx, {
        actorId: viewer.userId, action: viewer.teacher ? 'event.requested' : 'event.created', entity: 'Event', entityId: id,
        after: { eventKind: kind, name: data.title, startsAt: rows[0]!.startsAt.toISOString(), ...(rows.length > 1 && { dates: rows.length, until }) },
      });
      const e = await this.bookings.lockEvent(tx, id);
      if (input.userId && kind !== 'CLASS') {
        await this.bookings.lockUsers(tx, input.userId);
        const { email } = await this.bookings.place(tx, e, input.userId, viewer.userId);
        mails.push(this.bookings.mail(email, `Agendamos: ${e.title}`, `Te esperamos el ${this.bookings.when(e.startsAt)}, con ${e.host.name ?? 'FitnessMode'}.`));
      }
      if (data.contactId) await this.mailContact(tx, e, mails, `Agendamos: ${e.title}`, `Hablamos el ${this.bookings.when(e.startsAt)}, con ${e.host.name ?? 'FitnessMode'}.`);
      if (!viewer.teacher && input.hostId !== viewer.userId) {
        mails.push(this.hostMail(e, `Nueva en tu agenda: ${e.title}`, `Te asignaron ${e.title}, el ${this.bookings.when(e.startsAt)}${rows.length > 1 ? ` y ${rows.length - 1} fechas más` : ''}.`));
      }
      return { id, count: rows.length };
    });
  }

  private hostMail = (e: EventRow, subject: string, text: string) => this.bookings.mail(e.host.email, subject, text, '/profesor');

  private async mailContact(tx: Tx, e: EventRow, mails: Mail[], subject: string, text: string) {
    const c = e.contactId ? await tx.contact.findUnique({ where: { id: e.contactId } }) : null;
    if (c?.email) mails.push({ to: c.email, subject, text });
  }

  /** Avisa a los inscriptos, a quienes esperan y al contacto de una llamada. */
  private async notify(tx: Tx, e: EventRow, mails: Mail[], subject: string, text: string) {
    const rows = await tx.booking.findMany({ where: { eventId: e.id, status: { not: 'CANCELED' } }, include: { user: { select: { email: true } } } });
    mails.push(...rows.map((b) => this.bookings.mail(b.user.email, subject, text)));
    await this.mailContact(tx, e, mails, subject, text);
    return rows.length;
  }

  // --- Cambiar ---

  /** El evento y, si se pide, los que siguen en su serie. Bloqueados y en orden de fecha. */
  private async targets(tx: Tx, id: string, scope: Scope): Promise<EventRow[]> {
    const e = await tx.event.findUnique({ where: { id } });
    if (!e) throw fail(404, 'NOT_FOUND', 'No encontramos esa clase.');
    const next = scope === 'FOLLOWING' && e.seriesId
      ? await tx.event.findMany({ where: { seriesId: e.seriesId, startsAt: { gte: e.startsAt }, status: { not: 'CANCELED' } }, select: { id: true } }) : [];
    const rows = await this.bookings.lockEvents(tx, [...new Set([id, ...next.map((n) => n.id)])]);
    const open = rows.filter((r) => r.status !== 'CANCELED' && r.startsAt > this.clock.now());
    if (!open.some((r) => r.id === id)) throw fail(409, 'CLOSED', 'Ya empezó o está cancelada: no se puede cambiar.');
    return open;
  }

  /** RF-97: mover valida choques y avisa a los inscriptos. En una serie, mueve la misma cantidad de días y deja la hora elegida. */
  async update(id: string, input: Details & { scope: Scope; onConflict: 'FAIL' | 'FORCE' }, actorId: string): Promise<void> {
    const changed = await this.bookings.run(async (tx, mails) => {
      const events = await this.targets(tx, id, input.scope);
      const first = events.find((e) => e.id === id)!;
      const shift = Math.round((Date.parse(input.day) - Date.parse(localDate(first.startsAt, this.zone))) / 86_400_000);
      const title = input.title ?? first.title;
      const planned = events.map((e) => {
        const [startsAt, endsAt] = [e.startsAt, e.endsAt];
        const day = addDays(localDate(startsAt, this.zone), shift);
        const next = this.span(day, input.time, input.minutes);
        return { e, ...next, moved: +next.startsAt !== +startsAt || +next.endsAt !== +endsAt };
      });
      const newHost = events.some((e) => e.hostId !== input.hostId);
      if (newHost || first.discipline !== input.discipline) await this.checkHost(tx, { kind: first.kind, serviceId: first.serviceId, discipline: input.discipline, hostId: input.hostId });
      if (newHost || planned.some((p) => p.moved)) await this.usable(tx, input.hostId, planned, input.onConflict, events.map((e) => e.id));

      for (const { e, startsAt, endsAt, moved } of planned) {
        const capacity = e.kind === 'CLASS' ? input.capacity ?? e.capacity : 1;
        const booked = await tx.booking.count({ where: { eventId: e.id, status: 'BOOKED' } });
        if (capacity < booked) throw field('capacity', `Ya hay ${booked} personas anotadas${events.length > 1 ? ` el ${dm(localDate(e.startsAt, this.zone))}` : ''}`);
        const changedHost = e.hostId !== input.hostId;
        await tx.event.update({
          where: { id: e.id }, data: {
            title, description: input.description, discipline: input.discipline, difficulty: input.difficulty, equipment: input.equipment, capacity, hostId: input.hostId, startsAt, endsAt,
            studentCameras: input.studentCameras ?? e.studentCameras, videoSaver: input.videoSaver ?? e.videoSaver,
            ...(+startsAt !== +e.startsAt && { movedAt: this.clock.now() }), ...(changedHost && { replacementReason: null, offers: [] }),
          },
        });
        const now = await this.bookings.lockEvent(tx, e.id);
        const was = this.bookings.when(e.startsAt);
        if (moved && e.status === 'SCHEDULED') {
          await this.notify(tx, now, mails, `Cambio de horario: ${title}`, `${title} pasó del ${was} al ${this.bookings.when(startsAt)}. Si no podés, cancelá sin costo.`);
        } else if (changedHost && e.status === 'SCHEDULED') {
          await this.notify(tx, now, mails, `Cambio de profesor: ${title}`, `${title}, del ${was}, la va a dar ${now.host.name ?? 'otro profesor'}.`);
        }
        if (changedHost) {
          mails.push(this.hostMail(e, `Ya no das ${title}`, `${title}, del ${was}, la va a dar otra persona.`), this.hostMail(now, `Nueva en tu agenda: ${title}`, `Te asignaron ${title}, el ${this.bookings.when(startsAt)}.`));
        } else if (moved && e.hostId !== actorId) mails.push(this.hostMail(now, `Cambio de horario: ${title}`, `${title} pasó del ${was} al ${this.bookings.when(startsAt)}.`));
        if (capacity > e.capacity) await this.bookings.promote(tx, now, mails);
      }
      const facts = (x: { title: string; startsAt: Date; capacity: number; host: string | null }) => ({ name: x.title, startsAt: x.startsAt.toISOString(), capacity: x.capacity, host: x.host });
      const after = await tx.event.findUniqueOrThrow({ where: { id }, include: eventInclude });
      await audit(tx, {
        actorId, action: 'event.updated', entity: 'Event', entityId: id, before: facts({ ...first, host: first.host.name }),
        after: { ...facts({ ...after, host: after.host.name }), ...(events.length > 1 && { dates: events.length }) },
      });
      return planned.filter((p) => p.moved || p.e.hostId !== input.hostId).map((p) => p.e);
    });
    await this.live.closeOpen(changed);
  }

  /** RF-37: si se cancela la clase, todos recuperan lo que usaron. */
  async cancel(id: string, reason: string, scope: Scope, viewer: Viewer): Promise<void> {
    const closed = await this.bookings.run(async (tx, mails) => {
      const events = await this.targets(tx, id, scope);
      // El profesor solo retira lo que todavía no se publicó.
      if (viewer.teacher && events.some((e) => e.hostId !== viewer.userId || e.status !== 'REQUESTED' || e.kind !== 'CLASS')) throw fail(403, 'FORBIDDEN', 'Ya está publicada. Pedí un reemplazo.');
      for (const e of events) {
        await this.notify(tx, e, mails, `Se canceló: ${e.title}`, `Se canceló ${e.title}, del ${this.bookings.when(e.startsAt)}. Motivo: ${reason}. Si habías usado un crédito, te lo devolvimos.`);
        const rows = await tx.booking.findMany({ where: { eventId: e.id, status: { not: 'CANCELED' } } });
        await this.bookings.lockUsers(tx, ...rows.map((b) => b.userId));
        for (const b of rows) await this.bookings.release(tx, e, b, true, 'Clase cancelada');
        if (e.hostId !== viewer.userId) mails.push(this.hostMail(e, `Se canceló: ${e.title}`, `Se canceló ${e.title}, del ${this.bookings.when(e.startsAt)}. Motivo: ${reason}.`));
      }
      await tx.event.updateMany({ where: { id: { in: events.map((e) => e.id) } }, data: { status: 'CANCELED', canceledReason: reason, replacementReason: null } });
      await audit(tx, {
        actorId: viewer.userId, action: 'event.canceled', entity: 'Event', entityId: id, reason,
        after: { name: events[0]!.title, startsAt: events[0]!.startsAt.toISOString(), ...(events.length > 1 && { dates: events.length }) },
      });
      return events;
    });
    await this.live.closeOpen(closed);
  }

  /** Publica lo que pidió un profesor o confirma la sesión que pidió un alumno. Rechazar es cancelar. */
  async approve(id: string, scope: Scope, actorId: string): Promise<void> {
    await this.bookings.run(async (tx, mails) => {
      const events = (await this.targets(tx, id, scope)).filter((e) => e.status === 'REQUESTED');
      if (!events.length) throw fail(409, 'NO_CHANGE', 'Ya estaba confirmada.');
      await tx.event.updateMany({ where: { id: { in: events.map((e) => e.id) } }, data: { status: 'SCHEDULED' } });
      const e = events[0]!;
      await this.notify(tx, e, mails, `Confirmada: ${e.title}`, `${e.title} quedó confirmada para el ${this.bookings.when(e.startsAt)}, con ${e.host.name ?? 'FitnessMode'}.`);
      mails.push(this.hostMail(e, `Confirmada: ${e.title}`, `${e.title}, del ${this.bookings.when(e.startsAt)}${events.length > 1 ? ` y ${events.length - 1} fechas más` : ''}, quedó confirmada.`));
      await audit(tx, { actorId, action: 'event.approved', entity: 'Event', entityId: id, after: { name: e.title, startsAt: e.startsAt.toISOString(), ...(events.length > 1 && { dates: events.length }) } });
    });
  }

  // --- Reemplazos (RF-30) ---

  async askReplacement(id: string, reason: string, teacherId: string): Promise<{ notified: number }> {
    return this.bookings.run(async (tx, mails) => {
      const [e] = await this.targets(tx, id, 'ONE');
      if (e!.hostId !== teacherId) throw fail(404, 'NOT_FOUND', 'No encontramos esa clase.');
      if (e!.status !== 'SCHEDULED' || e!.kind === 'CALL') throw fail(409, 'NO_CHANGE', 'Esta no necesita reemplazo.');
      await tx.event.update({ where: { id }, data: { replacementReason: reason, offers: [] } });
      await audit(tx, { actorId: teacherId, action: 'event.replacement_asked', entity: 'Event', entityId: id, after: { name: e!.title, startsAt: e!.startsAt.toISOString() }, reason });
      const others = (await tx.teacher.findMany({ where: { active: true, userId: { not: teacherId } }, include: { user: true, services: true } })).filter((t) => qualifies(t, e!));
      mails.push(...others.map((t) => this.bookings.mail(t.user.email, `Se busca reemplazo: ${e!.title}`, `${e!.host.name ?? 'Un profesor'} no puede dar ${e!.title}, el ${this.bookings.when(e!.startsAt)}. Si podés, ofrecete desde tu agenda.`, '/profesor')));
      return { notified: others.length };
    });
  }

  async dropReplacement(id: string, teacherId: string): Promise<void> {
    const { count } = await this.db.event.updateMany({ where: { id, hostId: teacherId, replacementReason: { not: null } }, data: { replacementReason: null, offers: [] } });
    if (!count) throw fail(409, 'NO_CHANGE', 'Ese pedido ya no está abierto.');
  }

  private open = (): Prisma.EventWhereInput => ({ status: 'SCHEDULED', replacementReason: { not: null }, startsAt: { gt: this.clock.now() } });

  /** Las clases que buscan reemplazo y este profesor puede dar. */
  async replacements(teacherId: string): Promise<EventDto[]> {
    const me = await this.db.teacher.findUnique({ where: { userId: teacherId }, include: { services: true } });
    if (!me?.active) return [];
    const rows = await this.db.event.findMany({ where: { ...this.open(), hostId: { not: teacherId } } });
    return this.toDtos({ id: { in: rows.filter((e) => qualifies(me, e)).map((e) => e.id) } }, { userId: teacherId, teacher: true });
  }

  async offer(id: string, teacherId: string): Promise<void> {
    if (!(await this.replacements(teacherId)).some((e) => e.id === id)) throw fail(404, 'NOT_FOUND', 'Esa clase ya no busca reemplazo.');
    await this.bookings.run(async (tx) => {
      const [e] = await this.targets(tx, id, 'ONE');
      if (e!.replacementReason === null) throw fail(404, 'NOT_FOUND', 'Esa clase ya no busca reemplazo.');
      if (e!.offers.includes(teacherId)) return;
      await this.usable(tx, teacherId, [e!], 'FORCE');
      await tx.event.update({ where: { id }, data: { offers: { push: teacherId } } });
    });
  }

  // --- El día de la clase ---

  async message(id: string, text: string, viewer: Viewer): Promise<{ sent: number }> {
    return this.bookings.run(async (tx, mails) => {
      const e = await this.bookings.lockEvent(tx, id);
      if (viewer.teacher && e.hostId !== viewer.userId) throw fail(404, 'NOT_FOUND', 'No encontramos esa clase.');
      await this.notify(tx, e, mails, `${e.title}: mensaje de ${viewer.teacher ? e.host.name ?? 'tu profesor' : 'FitnessMode'}`, text);
      if (!mails.length) throw fail(409, 'EMPTY', 'No hay a quién escribirle.');
      await audit(tx, { actorId: viewer.userId, action: 'event.message_sent', entity: 'Event', entityId: id, after: { name: e.title, message: text, recipients: mails.length } });
      return { sent: mails.length };
    });
  }

  async attendance(id: string, bookingId: string, attended: boolean | null, viewer: Viewer): Promise<void> {
    const e = await this.db.event.findFirst({ where: { id, hostId: viewer.teacher ? viewer.userId : undefined, status: 'SCHEDULED' } });
    if (!e) throw fail(404, 'NOT_FOUND', 'No encontramos esa clase.');
    if (addMinutes(this.clock.now(), 15) < e.startsAt) throw fail(409, 'TOO_EARLY', 'La asistencia se toma desde 15 minutos antes de la clase.');
    const { count } = await this.db.booking.updateMany({ where: { id: bookingId, eventId: id, status: 'BOOKED' }, data: { attended } });
    if (!count) throw fail(404, 'NOT_FOUND', 'Esa persona ya no está en la clase.');
  }

  /** RF-102: cómo salió una sesión o una llamada. Si era con un contacto, deja la nota y puede moverlo de etapa. */
  async result(id: string, input: { outcome: 'DONE' | 'NO_SHOW'; note: string | null; stage: Exclude<ContactStage, 'CUSTOMER'> | null }, viewer: Viewer): Promise<void> {
    const contactId = await this.db.$transaction(async (tx) => {
      const e = await this.bookings.lockEvent(tx, id);
      if (viewer.teacher && e.hostId !== viewer.userId) throw fail(404, 'NOT_FOUND', 'No encontramos esa sesión.');
      if (e.kind === 'CLASS' || e.status !== 'SCHEDULED') throw fail(409, 'NO_CHANGE', 'No corresponde cargar un resultado.');
      if (e.startsAt > this.clock.now()) throw fail(409, 'TOO_EARLY', 'Todavía no empezó.');
      await tx.event.update({ where: { id }, data: { outcome: input.outcome } });
      await tx.booking.updateMany({ where: { eventId: id, status: 'BOOKED' }, data: { attended: input.outcome === 'DONE' } });
      const b = await tx.booking.findFirst({ where: { eventId: id, status: 'BOOKED' } });
      const body = `${e.title}: ${input.outcome === 'DONE' ? 'se hizo' : 'no se presentó'}.${input.note ? ` ${input.note}` : ''}`;
      if (b || e.contactId) await tx.note.create({ data: { userId: b?.userId, contactId: b ? null : e.contactId, kind: 'CALL', body, authorId: viewer.userId } });
      await audit(tx, { actorId: viewer.userId, action: 'event.result', entity: 'Event', entityId: id, after: { name: e.title, outcome: input.outcome } });
      return e.contactId;
    });
    if (contactId && input.stage && !viewer.teacher) await this.contacts.move(contactId, input.stage, input.note, viewer.userId);
  }

  // --- Sesiones 1:1 que pide el alumno (RF-101) ---

  async sessionOptions(tx: Tx = this.db): Promise<SessionOptionDto[]> {
    const services = await tx.service.findMany({
      where: { active: true, kind: 'ONE_ON_ONE', teachers: { some: { teacher: { active: true, availability: { some: {} } } } } }, orderBy: { name: 'asc' },
      include: { teachers: { where: { teacher: { active: true, availability: { some: {} } } }, include: { teacher: { include: { user: true } } } } },
    });
    return services.map((s) => ({
      serviceId: s.id, name: s.name, description: s.description, minutes: s.durationMin ?? 45,
      teachers: s.teachers.map(({ teacher: t }) => ({ id: t.userId, name: t.user.name ?? 'Profesor', bio: t.bio })),
    }));
  }

  /** Solo días que el plan cubre, y con margen para que el equipo confirme. */
  async slots(userId: string, serviceId: string, teacherId: string, tx: Tx = this.db): Promise<string[]> {
    const option = (await this.sessionOptions(tx)).find((s) => s.serviceId === serviceId && s.teachers.some((t) => t.id === teacherId));
    if (!option) throw fail(404, 'NOT_FOUND', 'Esa sesión ya no está disponible.');
    // Uno detrás de otro: una transacción usa una sola conexión.
    const t = await tx.teacher.findUniqueOrThrow({ where: { userId: teacherId }, include: { availability: true, timeOff: true } });
    const covers = await this.bookings.covers(tx, userId);
    const { cancelHours } = await this.bookings.settings(tx);
    const days = Array.from({ length: 14 }, (_, i) => addDays(this.today(), i)).filter((d) => pickCover(covers, serviceId, d).cover);
    if (!days.length) return [];
    const busy = await tx.event.findMany({
      where: {
        status: { not: 'CANCELED' }, endsAt: { gt: this.clock.now() }, startsAt: { lt: instant(addDays(days.at(-1)!, 1), '00:00', this.zone) },
        OR: [{ hostId: teacherId }, { bookings: { some: { userId, status: 'BOOKED' } } }],
      },
    });
    return freeSlots({
      days, minutes: option.minutes, rules: t.availability, timeOff: t.timeOff.map((x) => ({ startsOn: dateOnly(x.startsOn), endsOn: dateOnly(x.endsOn) })),
      busy, notBefore: addMinutes(this.clock.now(), Math.max(1, cancelHours) * 60), timeZone: this.zone,
    }).map((d) => d.toISOString());
  }

  async requestSession(userId: string, input: { serviceId: string; teacherId: string; startsAt: string }): Promise<{ confirmed: boolean }> {
    const startsAt = new Date(input.startsAt);
    return this.bookings.run(async (tx, mails) => {
      await this.bookings.lockUsers(tx, input.teacherId, userId);
      // Con las dos personas bloqueadas, el horario que figura libre lo sigue estando.
      if (!(await this.slots(userId, input.serviceId, input.teacherId, tx)).includes(startsAt.toISOString())) throw fail(409, 'TAKEN', 'Ese horario ya no está libre. Elegí otro.');
      const service = await tx.service.findUniqueOrThrow({ where: { id: input.serviceId } });
      const { autoConfirmRequests: confirmed } = await this.bookings.settings(tx);
      const { id } = await tx.event.create({
        data: {
          kind: 'ONE_ON_ONE', status: confirmed ? 'SCHEDULED' : 'REQUESTED', title: service.name, discipline: service.discipline, serviceId: service.id, hostId: input.teacherId,
          startsAt, endsAt: addMinutes(startsAt, service.durationMin ?? 45), capacity: 1, createdAt: this.clock.now(),
        },
      });
      const e = await this.bookings.lockEvent(tx, id);
      const { email } = await this.bookings.place(tx, e, userId, userId);
      const when = this.bookings.when(startsAt);
      if (confirmed) {
        mails.push(this.bookings.mail(email, `Confirmada: ${e.title}`, `Te esperamos el ${when}, con ${e.host.name ?? 'FitnessMode'}.`), this.hostMail(e, `Nueva en tu agenda: ${e.title}`, `Reservaron ${e.title} con vos, el ${when}.`));
      }
      return { confirmed };
    });
  }

  // --- Configuración ---

  async settings(): Promise<SettingsDto> {
    const { cancelHours, autoConfirmRequests } = await this.bookings.settings();
    return { cancelHours, autoConfirmRequests };
  }

  async saveSettings(input: SettingsDto, actorId: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const { id: _, ...before } = await this.bookings.settings(tx);
      await tx.setting.update({ where: { id: 1 }, data: input });
      await audit(tx, { actorId, action: 'settings.updated', entity: 'Setting', entityId: '1', before, after: { ...input } });
    });
  }
}
