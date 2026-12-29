import { Inject, Injectable } from '@nestjs/common';
import {
  pickCover, VIDEO_DONE, VIDEO_STATUSES, type Difficulty, type LibraryDto, type LibraryItemDto, type LibraryVideoDto, type VideoDto, type VideoOptionsDto,
  type VideoPlaybackDto, type VideosPageDto, type VideoStatus, type VideoUploadDto,
} from '@fm/domain';
import { audit } from './audit.js';
import { BookingsService } from './bookings.service.js';
import { CONFIG, type Config } from './config.js';
import { Clock, Db, type Tx } from './db.js';
import type { Prisma } from './generated/client.js';
import { fail } from './http.js';
import { Mailer } from './mail.js';
import { PlansService } from './plans.service.js';
import { ProgramsService } from './programs.service.js';
import { VideoStore, type Asset, type Stored } from './video-store.js';

const person = { select: { id: true, name: true } } as const;
const include = {
  teacher: { select: { userId: true, user: { select: { name: true, email: true } } } }, services: { ...person, orderBy: { name: 'asc' } }, poster: { select: { videoId: true } },
  _count: { select: { views: { where: { watchedAt: { not: null } } } } },
} satisfies Prisma.VideoInclude;
type Row = Prisma.VideoGetPayload<{ include: typeof include }>;
type Mark = { position: number; watchedAt: Date | null; completedAt: Date | null; favorite: boolean };

/** Quién hace el cambio. Un profesor solo llega a sus propios videos. */
export interface Actor { userId: string; teacher: boolean }
export interface NewVideo { fileName: string; size: number; contentType: string }
export interface VideoInput {
  title: string; description: string | null; discipline: string | null; difficulty: Difficulty; equipment: string | null;
  /** Los cambia solo el equipo. */
  teacherId?: string | null; serviceIds?: string[];
}

const PAGE = 24;
const OPEN: VideoStatus[] = ['UPLOADING', 'PROCESSING', 'FAILED', 'DRAFT', 'REJECTED'];
const AFTER = { PROCESSING: 'PROCESSING', READY: 'DRAFT', FAILED: 'FAILED' } as const;
const onDemand = { kind: 'ON_DEMAND', active: true } as const;
const nameOf = (u: { name: string | null; email: string }) => u.name ?? u.email;
const posterOf = (v: { id: string; poster: object | null }) => (v.poster ? `/api/videos/${v.id}/poster` : null);
const asset = (v: Row): Asset & { title: string } => ({ assetId: v.assetId, playbackId: v.playbackId, size: Number(v.size), contentType: v.contentType, seconds: v.seconds, title: v.title });

const toDto = (v: Row): VideoDto => ({
  id: v.id, status: v.status, title: v.title, description: v.description, discipline: v.discipline, difficulty: v.difficulty, equipment: v.equipment,
  teacher: v.teacher && { id: v.teacher.userId, name: nameOf(v.teacher.user) }, services: v.services, fileName: v.fileName, size: Number(v.size), seconds: v.seconds,
  poster: posterOf(v), rejection: v.rejection, createdAt: v.createdAt.toISOString(), publishedAt: v.publishedAt?.toISOString() ?? null, viewers: v._count.views,
});
const toItem = (v: Row, m?: Mark): LibraryItemDto => ({
  id: v.id, title: v.title, discipline: v.discipline, difficulty: v.difficulty, teacher: v.teacher && nameOf(v.teacher.user), seconds: v.seconds, poster: posterOf(v),
  publishedAt: v.publishedAt!.toISOString(), favorite: m?.favorite ?? false, completed: !!m?.completedAt, position: m?.position ?? 0, watchedAt: m?.watchedAt?.toISOString() ?? null,
});

/** Clases pregrabadas: subida, revisión y biblioteca. */
@Injectable()
export class VideosService {
  constructor(
    private readonly db: Db, private readonly clock: Clock, private readonly store: VideoStore, private readonly bookings: BookingsService,
    private readonly plans: PlansService, private readonly mailer: Mailer, private readonly programs: ProgramsService, @Inject(CONFIG) private readonly config: Config,
  ) {}

  private needStore() {
    if (!this.store.enabled) throw fail(503, 'VIDEOS_OFF', 'Los videos todavía no están activados.');
  }
  private own = (a: Actor): Prisma.VideoWhereInput => (a.teacher ? { teacherId: a.userId } : {});

  private async find(tx: Tx, id: string, actor: Actor): Promise<Row> {
    const v = await tx.video.findFirst({ where: { id, ...this.own(actor) }, include });
    if (!v) throw fail(404, 'NOT_FOUND', 'No encontramos ese video.');
    return v;
  }

  /** Bloquea el video: dos personas que lo revisan a la vez no se pisan. */
  private async lock(tx: Tx, id: string, actor: Actor): Promise<Row> {
    await tx.$queryRaw`SELECT 1 FROM "Video" WHERE "id" = ${id}::uuid FOR UPDATE`;
    return this.find(tx, id, actor);
  }

  private expect(v: Row, ...statuses: VideoStatus[]) {
    if (!statuses.includes(v.status)) throw fail(409, 'BAD_STATUS', 'El video cambió de estado. Actualizá la página.');
  }

  // --- Carga y edición ---

  async list(actor: Actor, { status, q, page }: { status?: VideoStatus; q?: string; page: number }): Promise<VideosPageDto> {
    await this.sync(this.own(actor));
    const contains = { contains: q, mode: 'insensitive' as const };
    const base: Prisma.VideoWhereInput = { ...this.own(actor), ...(q && { OR: [{ title: contains }, { discipline: contains }, { teacher: { user: { name: contains } } }] }) };
    const where = { ...base, status };
    const [rows, total, groups] = await Promise.all([
      this.db.video.findMany({ where, include, orderBy: { id: 'desc' }, skip: page * PAGE, take: PAGE }),
      this.db.video.count({ where }),
      this.db.video.groupBy({ by: ['status'], where: base, _count: { _all: true } }),
    ]);
    const counts = Object.fromEntries(VIDEO_STATUSES.map((s) => [s, groups.find((g) => g.status === s)?._count._all ?? 0])) as Record<VideoStatus, number>;
    return { items: rows.map(toDto), total, counts };
  }

  async options(): Promise<VideoOptionsDto> {
    const [services, teachers] = await Promise.all([
      this.db.service.findMany({ where: onDemand, ...person, orderBy: { name: 'asc' } }),
      this.db.teacher.findMany({ where: { active: true }, include: { user: { select: { name: true, email: true } } } }),
    ]);
    return { services, teachers: teachers.map((x) => ({ id: x.userId, name: nameOf(x.user) })).sort((a, b) => a.name.localeCompare(b.name)) };
  }

  async create(actor: Actor, input: NewVideo): Promise<{ id: string; upload: VideoUploadDto }> {
    this.needStore();
    const libraries = await this.db.service.findMany({ where: onDemand, select: { id: true } });
    const title = input.fileName.replace(/\.[^.]+$/, '').replaceAll('_', ' ').trim().slice(0, 120) || 'Video sin título';
    const { assetId, upload } = await this.store.create({ ...input, title });
    const v = await this.db.video.create({
      data: {
        ...input, title, assetId, uploadedById: actor.userId, teacherId: actor.teacher ? actor.userId : null, createdAt: this.clock.now(),
        // Con una sola biblioteca no hay qué elegir. Con varias, lo decide el equipo antes de publicar.
        services: libraries.length === 1 ? { connect: libraries } : undefined,
      },
    });
    return { id: v.id, upload };
  }

  /** Para retomar una carga cortada. */
  async resume(actor: Actor, id: string): Promise<VideoUploadDto> {
    this.needStore();
    const v = await this.find(this.db, id, actor);
    this.expect(v, 'UPLOADING');
    const { assetId, upload } = await this.store.resume(asset(v));
    if (assetId !== v.assetId) await this.db.video.updateMany({ where: { id, assetId: v.assetId }, data: { assetId } });
    return upload;
  }

  async uploaded(actor: Actor, id: string, input: { seconds: number | null; poster: Uint8Array<ArrayBuffer> | null }): Promise<void> {
    this.needStore();
    const v = await this.find(this.db, id, actor);
    if (v.status !== 'UPLOADING') return;
    const stored = await this.store.finish(asset(v));
    if (!stored) throw fail(409, 'NOT_READY', 'El video todavía no llegó completo.');
    await this.settle(v, stored, input);
  }

  /** Guarda en qué quedó el archivo. Si otro pedido ya lo hizo, no cambia nada. */
  private async settle(v: Row, s: Stored, seen: { seconds: number | null; poster: Uint8Array<ArrayBuffer> | null }) {
    const poster = seen.poster ?? (s.state === 'READY' && !v.poster ? await this.store.poster({ ...asset(v), ...s }) : null);
    await this.db.$transaction(async (tx) => {
      const { count } = await tx.video.updateMany({
        where: { id: v.id, status: v.status, assetId: v.assetId },
        data: { status: AFTER[s.state], assetId: s.assetId, playbackId: s.playbackId, seconds: s.seconds ?? seen.seconds },
      });
      if (count && poster) await tx.videoPoster.create({ data: { videoId: v.id, data: poster } });
    });
  }

  /** Pregunta por los que se están procesando. Si el proveedor no responde, la lista se ve igual. */
  private async sync(where: Prisma.VideoWhereInput) {
    if (!this.store.enabled) return;
    const rows = await this.db.video.findMany({ where: { ...where, status: 'PROCESSING' }, include, take: 10, orderBy: { id: 'asc' } });
    await Promise.allSettled(rows.map(async (v) => {
      const s = await this.store.check(asset(v));
      if (s.state !== 'PROCESSING') await this.settle(v, s, { seconds: v.seconds, poster: null });
    }));
  }

  async update(actor: Actor, id: string, { serviceIds, teacherId, ...input }: VideoInput): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const v = await this.lock(tx, id, actor);
      if (actor.teacher) this.expect(v, ...OPEN);
      const staff: Prisma.VideoUncheckedUpdateInput = {};
      if (!actor.teacher) {
        if (serviceIds) {
          const kept = v.services.map((s) => s.id);
          const valid = await tx.service.count({ where: { id: { in: serviceIds }, OR: [onDemand, { id: { in: kept } }] } });
          if (valid !== new Set(serviceIds).size) throw fail(400, 'BAD_ITEMS', 'Hay una biblioteca que ya no existe.');
          if (v.status === 'PUBLISHED' && !serviceIds.length) throw this.noLibrary();
          staff.services = { set: serviceIds.map((x) => ({ id: x })) };
        }
        if (teacherId !== undefined && teacherId !== (v.teacher?.userId ?? null)) {
          if (v.status === 'REVIEW') throw fail(409, 'IN_REVIEW', 'Resolvé la revisión antes de cambiar el profesor.');
          if (teacherId && !(await tx.teacher.count({ where: { userId: teacherId } }))) throw fail(400, 'BAD_TEACHER', 'Ese profesor ya no existe.');
          staff.teacherId = teacherId;
        }
      }
      const after = await tx.video.update({ where: { id }, data: { ...input, ...staff }, include });
      const facts = (x: Row) => ({ name: x.title, discipline: x.discipline, host: x.teacher ? nameOf(x.teacher.user) : null, includes: x.services.map((s) => s.name).join(', ') });
      if (!actor.teacher) await audit(tx, { actorId: actor.userId, action: 'video.updated', entity: 'Video', entityId: id, before: facts(v), after: facts(after) });
    });
  }

  /** all: también lo que subieron otros y lo que se retiró de la biblioteca. */
  async remove(actor: Actor, id: string, all = false): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const v = await this.lock(tx, id, actor);
      const mine = actor.teacher || v.uploadedById === actor.userId;
      if (!all && (!mine || !OPEN.includes(v.status))) throw fail(actor.teacher ? 409 : 403, 'NOT_YOURS', 'No podés borrar este video. Pedíselo a un administrador.');
      if (v.status === 'PUBLISHED' || v.status === 'REVIEW') throw fail(409, 'BAD_STATUS', v.status === 'REVIEW' ? 'Está en revisión: publicalo o rechazalo primero.' : 'Retiralo de la biblioteca antes de borrarlo.');
      await tx.video.delete({ where: { id } });
      await audit(tx, { actorId: actor.userId, action: 'video.deleted', entity: 'Video', entityId: id, before: { name: v.title } });
      // Al final y adentro: si el proveedor falla el video sigue en la lista, y no queda un archivo pago sin dueño.
      await this.store.remove(asset(v));
    });
  }

  // --- Revisión y publicación ---

  async submit(actor: Actor, id: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const v = await this.lock(tx, id, actor);
      this.expect(v, 'DRAFT', 'REJECTED');
      await tx.video.update({ where: { id }, data: { status: 'REVIEW', rejection: null } });
      await audit(tx, { actorId: actor.userId, action: 'video.submitted', entity: 'Video', entityId: id, after: { name: v.title } });
    });
  }

  private noLibrary = () => fail(400, 'NO_LIBRARY', 'Datos incompletos', { fields: { serviceIds: 'Elegí en qué biblioteca se ve' } });

  private tell = (v: Row, actorId: string, subject: string, text: string) =>
    v.teacher && v.teacher.userId !== actorId ? this.mailer.send({ to: v.teacher.user.email, subject, text, link: { label: 'Ver mis videos', url: `${this.config.WEB_URL}/profesor/videos` } }) : undefined;

  async publish(actorId: string, id: string): Promise<void> {
    const v = await this.db.$transaction(async (tx) => {
      const v = await this.lock(tx, id, { userId: actorId, teacher: false });
      this.expect(v, 'DRAFT', 'REVIEW', 'REJECTED', 'ARCHIVED');
      if (!v.services.length) throw this.noLibrary();
      // Si se vuelve a publicar conserva su fecha: no es una novedad.
      await tx.video.update({ where: { id }, data: { status: 'PUBLISHED', rejection: null, publishedAt: v.publishedAt ?? this.clock.now() } });
      await audit(tx, { actorId, action: 'video.published', entity: 'Video', entityId: id, after: { name: v.title, includes: v.services.map((s) => s.name).join(', ') } });
      return v;
    });
    if (v.status === 'REVIEW') await this.tell(v, actorId, `Publicamos tu video: ${v.title}`, `Tu video "${v.title}" ya está en la biblioteca.`);
  }

  async reject(actorId: string, id: string, reason: string): Promise<void> {
    const v = await this.db.$transaction(async (tx) => {
      const v = await this.lock(tx, id, { userId: actorId, teacher: false });
      this.expect(v, 'REVIEW');
      await tx.video.update({ where: { id }, data: { status: 'REJECTED', rejection: reason } });
      await audit(tx, { actorId, action: 'video.rejected', entity: 'Video', entityId: id, after: { name: v.title }, reason });
      return v;
    });
    await this.tell(v, actorId, `Tu video necesita cambios: ${v.title}`, `Revisamos "${v.title}" y todavía no lo publicamos. Comentario: ${reason}`);
  }

  async archive(actorId: string, id: string, reason: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const v = await this.lock(tx, id, { userId: actorId, teacher: false });
      this.expect(v, 'PUBLISHED');
      await tx.video.update({ where: { id }, data: { status: 'ARCHIVED' } });
      await audit(tx, { actorId, action: 'video.archived', entity: 'Video', entityId: id, after: { name: v.title }, reason });
    });
  }

  /** Para verlo antes de publicarlo. */
  async preview(actor: Actor, id: string): Promise<VideoPlaybackDto> {
    this.needStore();
    const v = await this.find(this.db, id, actor);
    if (v.status === 'UPLOADING' || v.status === 'PROCESSING' || v.status === 'FAILED') throw fail(409, 'NOT_READY', 'El video todavía no está listo.');
    return this.store.playback(asset(v));
  }

  // --- Biblioteca del alumno ---

  /** Bibliotecas que cubre hoy su plan o su empresa. */
  private async libraries(userId: string): Promise<string[]> {
    const covers = await this.bookings.covers(this.db, userId);
    const today = this.plans.today();
    const mine = [...new Set(covers.map((c) => c.serviceId))].filter((s) => pickCover(covers, s, today).reason === 'OK');
    return mine.length ? (await this.db.service.findMany({ where: { id: { in: mine }, kind: 'ON_DEMAND' }, select: { id: true } })).map((s) => s.id) : [];
  }

  async library(userId: string): Promise<LibraryDto> {
    this.needStore();
    const ids = await this.libraries(userId);
    if (!ids.length) return { included: false, items: [], programs: [] };
    const [rows, marks] = await Promise.all([
      this.db.video.findMany({ where: { status: 'PUBLISHED', services: { some: { id: { in: ids } } } }, include, orderBy: { publishedAt: 'desc' } }),
      this.db.videoView.findMany({ where: { userId } }),
    ]);
    const mine = new Map(marks.map((m) => [m.videoId, m]));
    return { included: true, items: rows.map((v) => toItem(v, mine.get(v.id))), programs: await this.programs.library(rows.map((v) => v.id)) };
  }

  private async watchable(userId: string, id: string): Promise<Row> {
    this.needStore();
    const v = await this.db.video.findFirst({ where: { id, status: 'PUBLISHED' }, include });
    if (!v) throw fail(404, 'NOT_FOUND', 'Este video ya no está en la biblioteca.');
    const ids = await this.libraries(userId);
    if (!v.services.some((s) => ids.includes(s.id))) throw fail(403, 'NO_PLAN', 'Tu plan no incluye este video. Escribinos para sumarlo.');
    return v;
  }

  async watch(userId: string, id: string): Promise<LibraryVideoDto> {
    const v = await this.watchable(userId, id);
    const mark = await this.db.videoView.findUnique({ where: { userId_videoId: { userId, videoId: id } } });
    return { ...toItem(v, mark ?? undefined), description: v.description, equipment: v.equipment, playback: await this.store.playback(asset(v)) };
  }

  private mark(userId: string, videoId: string, data: Partial<Mark>) {
    return this.db.videoView.upsert({ where: { userId_videoId: { userId, videoId } }, create: { userId, videoId, ...data }, update: data });
  }

  /** Llega cada pocos segundos mientras mira, y vuelve a pedir el plan: una baja corta también lo que ya estaba abierto. */
  async progress(userId: string, id: string, position: number): Promise<{ completed: boolean }> {
    const v = await this.watchable(userId, id);
    const at = v.seconds === null ? position : Math.min(position, v.seconds);
    const done = v.seconds !== null && at >= v.seconds * VIDEO_DONE;
    const now = this.clock.now();
    const m = await this.mark(userId, id, { position: done ? 0 : at, watchedAt: now, ...(done && { completedAt: now }) });
    return { completed: m.completedAt !== null };
  }

  async complete(userId: string, id: string, on: boolean): Promise<void> {
    await this.watchable(userId, id);
    const now = this.clock.now();
    await this.mark(userId, id, on ? { position: 0, watchedAt: now, completedAt: now } : { completedAt: null });
  }

  async favorite(userId: string, id: string, on: boolean): Promise<void> {
    await this.watchable(userId, id);
    await this.mark(userId, id, { favorite: on });
  }

  /** staff: puede ver los videos desde el portal. */
  async poster(userId: string, id: string, staff: boolean): Promise<Uint8Array> {
    const p = await this.db.videoPoster.findUnique({ where: { videoId: id }, include: { video: { select: { teacherId: true } } } });
    if (!p) throw fail(404, 'NOT_FOUND', 'Este video no tiene imagen.');
    if (!staff && p.video.teacherId !== userId) await this.watchable(userId, id);
    return p.data;
  }
}
