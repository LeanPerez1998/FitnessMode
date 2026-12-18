import { Inject, Injectable, Logger } from '@nestjs/common';
import { addMinutes, LIVE_CLOSES, LIVE_OPENS, TEACHER_IDENTITY, type LiveDto, type LiveEntryDto, type LiveMessage, type LivePersonDto, type LiveRoomState } from '@fm/domain';
import { AccessToken, DataPacket_Kind, RoomServiceClient, TrackSource, type VideoGrant } from 'livekit-server-sdk';
import { audit } from './audit.js';
import { CONFIG, type Config } from './config.js';
import { Clock, Db } from './db.js';
import type { Prisma } from './generated/client.js';
import { fail } from './http.js';

const include = {
  host: { select: { id: true, name: true } },
} satisfies Prisma.EventInclude;
type LiveEvent = Prisma.EventGetPayload<{ include: typeof include }>;
const bookingInclude = { event: { select: { serviceId: true } }, user: { select: { name: true, status: true } }, assignment: true, planItem: { include: { plan: true } } } satisfies Prisma.BookingInclude;
type LiveBooking = Prisma.BookingGetPayload<{ include: typeof bookingInclude }>;

/** El token solo sirve para conectarse: una vez adentro, LiveKit lo renueva. */
const TOKEN_TTL = '2m';
const OFF = ['SUSPENDED', 'DISABLED'];

/**
 * Clases en vivo. Cada clase grupal usa dos salas, para que el servidor de video garantice que los alumnos no se vean:
 *  - escenario: publica el profesor; los alumnos solo reciben. Si el profesor les da la palabra, publican únicamente su micrófono.
 *  - cámaras: publican los alumnos; solo el profesor puede recibir.
 * Los alumnos tampoco mandan mensajes directos: pasan por la API, que se los entrega solo al profesor.
 * En una sesión de a dos no hay terceros y alcanza con el escenario.
 */
@Injectable()
export class LiveService {
  private readonly log = new Logger(LiveService.name);
  private readonly rooms: RoomServiceClient | null;

  constructor(private readonly db: Db, private readonly clock: Clock, @Inject(CONFIG) private readonly config: Config) {
    this.rooms = this.enabled ? new RoomServiceClient(config.LIVEKIT_URL!.replace(/^ws/, 'http'), config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET) : null;
  }

  get enabled(): boolean {
    return !!(this.config.LIVEKIT_URL && this.config.LIVEKIT_API_KEY && this.config.LIVEKIT_API_SECRET);
  }

  private stage = (eventId: string) => `${eventId}-escenario`;
  private cams = (eventId: string) => `${eventId}-camaras`;
  private server(): RoomServiceClient {
    if (!this.rooms) throw fail(503, 'LIVE_OFF', 'Las clases en vivo todavía no están activadas.');
    return this.rooms;
  }

  private opens = (e: { startsAt: Date }) => addMinutes(e.startsAt, -LIVE_OPENS);
  private closes = (e: { endsAt: Date }) => addMinutes(e.endsAt, LIVE_CLOSES);
  private inWindow = (e: { startsAt: Date; endsAt: Date }) => this.opens(e) <= this.clock.now() && this.clock.now() < this.closes(e);

  // --- Entrar ---

  /** Su reserva y su cuenta siguen en pie, y la cubre su plan. Si cambió de plan en plena clase, alcanza con que el nuevo la incluya. */
  private async allowed(b: LiveBooking): Promise<boolean> {
    if (b.status !== 'BOOKED' || b.expelledAt || OFF.includes(b.user.status)) return false;
    if (!b.assignment?.endedAt && !b.planItem?.plan.endedAt) return true;
    const { serviceId } = b.event;
    if (!serviceId) return true;
    return !!(await this.db.planItem.findFirst({ where: { serviceId, plan: { userId: b.userId, endedAt: null, startsOn: { lte: b.day }, endsOn: { gte: b.day } } } }))
      || !!(await this.db.assignment.findFirst({ where: { userId: b.userId, endedAt: null, company: { contract: { items: { some: { serviceId } } } } } }));
  }

  private async access(userId: string, eventId: string): Promise<{ e: LiveEvent; b: LiveBooking | null }> {
    const e = await this.db.event.findFirst({ where: { id: eventId, status: 'SCHEDULED', kind: { not: 'CALL' } }, include });
    if (!e) throw fail(404, 'NOT_FOUND', 'No encontramos esa clase. Quizás se canceló.');
    if (e.hostId === userId) return { e, b: null };
    const b = await this.db.booking.findFirst({ where: { eventId, userId, status: 'BOOKED' }, include: bookingInclude });
    if (b?.expelledAt) throw fail(403, 'EXPELLED', 'El profesor te sacó de esta clase.');
    if (!b || !(await this.allowed(b))) throw fail(404, 'NOT_FOUND', 'No tenés un lugar reservado en esta clase.');
    return { e, b };
  }

  private async asHost(userId: string, eventId: string): Promise<LiveEvent> {
    const { e, b } = await this.access(userId, eventId);
    if (b) throw fail(403, 'FORBIDDEN', 'Solo puede hacerlo quien da la clase.');
    return e;
  }

  private dto(e: LiveEvent, b: LiveBooking | null): LiveDto {
    const now = this.clock.now();
    return {
      id: e.id, title: e.title, kind: e.kind, teacher: e.host.name ?? 'Profesor', role: b ? 'STUDENT' : 'TEACHER',
      startsAt: e.startsAt.toISOString(), endsAt: e.endsAt.toISOString(), opensAt: this.opens(e).toISOString(), now: now.toISOString(),
      state: now < this.opens(e) ? 'EARLY' : now >= this.closes(e) || (b && e.liveEndedAt) ? 'ENDED' : 'OPEN',
      studentCameras: e.kind !== 'CLASS' || e.studentCameras, videoSaver: e.videoSaver,
    };
  }

  async info(userId: string, eventId: string): Promise<LiveDto> {
    const { e, b } = await this.access(userId, eventId);
    return this.dto(e, b);
  }

  private async token(identity: string, room: string, grant: VideoGrant): Promise<string> {
    const t = new AccessToken(this.config.LIVEKIT_API_KEY, this.config.LIVEKIT_API_SECRET, { identity, ttl: TOKEN_TTL });
    t.addGrant({ roomJoin: true, room, canPublishData: false, canUpdateOwnMetadata: false, ...grant });
    return t.toJwt();
  }

  async enter(userId: string, eventId: string): Promise<LiveEntryDto> {
    this.server();
    const { e, b } = await this.access(userId, eventId);
    const info = this.dto(e, b);
    if (info.state === 'EARLY') throw fail(409, 'TOO_EARLY', `La sala abre ${LIVE_OPENS} minutos antes.`);
    if (info.state === 'ENDED') throw fail(409, 'ENDED', 'La clase ya terminó.');
    const [stage, cams] = [this.stage(e.id), this.cams(e.id)];
    const { CAMERA, MICROPHONE } = TrackSource;
    const group = e.kind === 'CLASS';
    // Sin cámaras de alumnos no hay sala de cámaras: nadie se conecta a ella y no suma minutos.
    const camsRoom = group && e.studentCameras;
    const entry = { ...info, url: this.config.LIVEKIT_URL!, identity: b?.id ?? TEACHER_IDENTITY };
    if (!b) {
      // Si la había terminado sin querer, al volver a entrar se reabre.
      if (e.liveEndedAt) await this.db.event.update({ where: { id: e.id }, data: { liveEndedAt: null } });
      return {
        ...entry, stage: await this.token(TEACHER_IDENTITY, stage, { canPublish: true, canSubscribe: true }),
        cams: camsRoom ? await this.token(TEACHER_IDENTITY, cams, { canPublish: false, canSubscribe: true }) : null,
      };
    }
    // RF-22: entrar a la sala cuenta como asistencia. No pisa lo que haya cargado el profesor.
    await this.db.booking.updateMany({ where: { id: b.id, attended: null }, data: { attended: true } });
    return {
      ...entry,
      stage: await this.token(b.id, stage, group ? { canPublish: false, canSubscribe: true } : { canPublish: true, canPublishSources: [CAMERA, MICROPHONE], canSubscribe: true }),
      cams: camsRoom ? await this.token(b.id, cams, { canPublish: true, canPublishSources: [CAMERA], canSubscribe: false }) : null,
    };
  }

  // --- Durante la clase ---

  /** En la sala cada alumno es un código: los nombres los recibe solo quien da la clase. */
  async people(userId: string, eventId: string): Promise<LivePersonDto[]> {
    const e = await this.asHost(userId, eventId);
    const rows = await this.db.booking.findMany({ where: { eventId: e.id, status: 'BOOKED' }, include: { user: { select: { name: true } } }, orderBy: { user: { name: 'asc' } } });
    return rows.map((b) => ({ identity: b.id, name: b.user.name ?? 'Sin nombre' }));
  }

  private send = (eventId: string, message: LiveMessage, to?: string) =>
    this.server().sendData(this.stage(eventId), new TextEncoder().encode(JSON.stringify(message)), DataPacket_Kind.RELIABLE, { destinationIdentities: to ? [to] : undefined, topic: 'fm' });

  async message(userId: string, eventId: string, input: { text: string; to: string | null }): Promise<void> {
    const { e, b } = await this.access(userId, eventId);
    await this.gone(() => this.send(e.id, { type: 'chat', from: b?.id ?? TEACHER_IDENTITY, text: input.text, private: !b && !!input.to }, b ? TEACHER_IDENTITY : input.to ?? undefined), 'Esa persona ya no está en la sala.');
  }

  async react(userId: string, eventId: string, emoji: string): Promise<void> {
    const { e, b } = await this.access(userId, eventId);
    if (b) await this.gone(() => this.send(e.id, { type: 'reaction', from: b.id, emoji }, TEACHER_IDENTITY), 'La clase todavía no empezó.');
  }

  async hand(userId: string, eventId: string, up: boolean): Promise<void> {
    const { e, b } = await this.access(userId, eventId);
    if (b) await this.gone(() => this.server().updateParticipant(this.stage(e.id), b.id, { attributes: { hand: up ? String(this.clock.now().getTime()) : '' } }), 'Todavía no estás en la sala.');
  }

  /** Da o quita la palabra: el único permiso que suma es el del micrófono, y lo aplica el servidor de video. */
  async word(userId: string, eventId: string, identity: string, on: boolean): Promise<void> {
    const e = await this.asHost(userId, eventId);
    if (e.kind !== 'CLASS') throw fail(409, 'NO_CHANGE', 'En una sesión de a dos cada quien maneja su micrófono.');
    await this.gone(() => this.server().updateParticipant(this.stage(e.id), identity, {
      attributes: { hand: '' }, permission: { canSubscribe: true, canPublish: on, canPublishSources: on ? [TrackSource.MICROPHONE] : [], canPublishData: false },
    }), 'Esa persona ya no está en la sala.');
  }

  /** Tiempo del bloque: queda en la sala, así lo ve también quien entra después. */
  async timer(userId: string, eventId: string, input: { label: string | null; seconds: number } | null): Promise<void> {
    const e = await this.asHost(userId, eventId);
    const state: LiveRoomState = { timer: input && { ...input, endsAt: new Date(this.clock.now().getTime() + input.seconds * 1000).toISOString() } };
    await this.gone(() => this.server().updateRoomMetadata(this.stage(e.id), JSON.stringify(state)), 'Entrá a la sala para usar el temporizador.');
  }

  async expel(userId: string, eventId: string, identity: string): Promise<void> {
    const e = await this.asHost(userId, eventId);
    const b = await this.db.booking.findFirst({ where: { id: identity, eventId, status: 'BOOKED' }, include: { user: true } });
    if (!b) throw fail(404, 'NOT_FOUND', 'Esa persona ya no está en la clase.');
    await this.db.$transaction(async (tx) => {
      await tx.booking.update({ where: { id: b.id }, data: { expelledAt: this.clock.now() } });
      await audit(tx, { actorId: userId, action: 'live.expelled', entity: 'Event', entityId: e.id, after: { name: e.title, startsAt: e.startsAt.toISOString(), email: b.user.email } });
    });
    await this.kick(e.id, b.id);
  }

  /** Termina para todos. Quien tenía lugar y no entró queda como ausente; el profesor lo puede corregir. */
  async end(userId: string, eventId: string): Promise<void> {
    const e = await this.asHost(userId, eventId);
    this.server();
    await this.db.event.update({ where: { id: e.id }, data: { liveEndedAt: this.clock.now() } });
    if (e.kind === 'CLASS' && e.startsAt <= this.clock.now()) await this.db.booking.updateMany({ where: { eventId: e.id, status: 'BOOKED', attended: null }, data: { attended: false } });
    await this.close(e.id);
  }

  // --- Cortes: los llaman los demás servicios cuando alguien pierde el lugar ---

  private missing = (e: unknown) => (e as { code?: string; status?: number }).code === 'not_found' || (e as { status?: number }).status === 404;

  private async gone<T>(action: () => Promise<T>, message: string): Promise<void> {
    this.server();
    try {
      await action();
    } catch (e) {
      if (this.missing(e)) throw fail(409, 'NOT_IN_ROOM', message);
      throw e;
    }
  }

  /** Lo que ya se guardó no se deshace porque falle el servidor de video: se registra y se sigue. */
  private async attempt(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
    } catch (e) {
      if (!this.missing(e)) this.log.error(`LiveKit: ${(e as Error).message}`);
    }
  }

  /** Saca a alguien de las dos salas e invalida los permisos que ya tenía. */
  async kick(eventId: string, identity: string): Promise<void> {
    const revokeTokenTs = BigInt(Math.floor(Date.now() / 1000) + 1);
    const { rooms } = this;
    if (rooms) await Promise.all([this.stage(eventId), this.cams(eventId)].map((room) => this.attempt(() => rooms.removeParticipant(room, identity, { revokeTokenTs }))));
  }

  async close(eventId: string): Promise<void> {
    const { rooms } = this;
    if (rooms) await Promise.all([this.stage(eventId), this.cams(eventId)].map((room) => this.attempt(() => rooms.deleteRoom(room))));
  }

  /** Cierra las salas abiertas de clases que se cancelaron, se movieron o cambiaron de profesor. */
  async closeOpen(events: { id: string; startsAt: Date; endsAt: Date }[]): Promise<void> {
    for (const e of events) if (this.inWindow(e)) await this.close(e.id);
  }

  /** Después de una suspensión, una baja o un cambio de plan: si está en una clase y ya no le corresponde, sale en el momento. */
  async recheck(userId: string): Promise<void> {
    if (!this.rooms) return;
    const now = this.clock.now();
    const rows = await this.db.booking.findMany({
      where: { userId, event: { startsAt: { lte: addMinutes(now, LIVE_OPENS) }, endsAt: { gt: addMinutes(now, -LIVE_CLOSES) } } }, include: bookingInclude,
    });
    for (const b of rows) if (!(await this.allowed(b))) await this.kick(b.eventId, b.id);
  }
}
