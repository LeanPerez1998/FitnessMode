import { Injectable } from '@nestjs/common';
import type { Difficulty, LibraryProgramDto, ProgramDto } from '@fm/domain';
import { audit } from './audit.js';
import { Clock, Db, type Tx } from './db.js';
import type { Prisma } from './generated/client.js';
import { fail } from './http.js';

const include = {
  videos: {
    orderBy: { position: 'asc' },
    include: { video: { select: { id: true, title: true, status: true, seconds: true, poster: { select: { videoId: true } }, services: { select: { id: true, name: true }, orderBy: { name: 'asc' } } } } },
  },
} satisfies Prisma.ProgramInclude;
type Row = Prisma.ProgramGetPayload<{ include: typeof include }>;

export interface ProgramInput {
  published: boolean; title: string; description: string | null; difficulty: Difficulty;
  /** null: es una serie, sin semanas. */
  weeks: number | null;
  videos: { id: string; week: number | null }[];
}

const toDto = (p: Row): ProgramDto => ({
  id: p.id, published: p.published, title: p.title, description: p.description, difficulty: p.difficulty, weeks: p.weeks,
  videos: p.videos.map(({ week, video: { poster, ...v } }) => ({ ...v, week, poster: poster && `/api/videos/${v.id}/poster` })),
});
const facts = (p: Row) => ({ name: p.title, weeks: p.weeks, includes: p.videos.map((v) => v.video.title).join(', ') });

/** Programas y series: videos de la biblioteca, en orden. No dan acceso: cada video se ve según el plan. */
@Injectable()
export class ProgramsService {
  constructor(private readonly db: Db, private readonly clock: Clock) {}

  private async find(tx: Tx, id: string): Promise<Row> {
    const p = await tx.program.findUnique({ where: { id }, include });
    if (!p) throw fail(404, 'NOT_FOUND', 'No encontramos ese programa.');
    return p;
  }
  private async lock(tx: Tx, id: string): Promise<Row> {
    await tx.$queryRaw`SELECT 1 FROM "Program" WHERE "id" = ${id}::uuid FOR UPDATE`;
    return this.find(tx, id);
  }

  async list(): Promise<ProgramDto[]> {
    return (await this.db.program.findMany({ include, orderBy: { id: 'desc' } })).map(toDto);
  }

  async get(id: string): Promise<ProgramDto> {
    return toDto(await this.find(this.db, id));
  }

  /** Crea si no hay id. approve: puede publicar y dejar de publicar. */
  async save(actorId: string, id: string | null, { videos, ...data }: ProgramInput, approve: boolean): Promise<{ id: string }> {
    return this.db.$transaction(async (tx) => {
      const before = id ? await this.lock(tx, id) : null;
      const switched = data.published !== (before?.published ?? false);
      if (switched && !approve) throw fail(403, 'FORBIDDEN', 'No tenés permiso para publicar. Pedíselo a un administrador.');
      const found = await tx.video.findMany({ where: { id: { in: videos.map((v) => v.id) }, status: { notIn: ['UPLOADING', 'PROCESSING', 'FAILED'] } }, select: { status: true } });
      if (found.length !== videos.length) throw fail(400, 'BAD_ITEMS', 'Hay un video que ya no existe. Actualizá la página.');
      if (data.published && !found.some((v) => v.status === 'PUBLISHED')) throw fail(400, 'EMPTY', 'Para publicarlo tiene que incluir al menos un video publicado.');
      const saved = before ? await tx.program.update({ where: { id: before.id }, data }) : await tx.program.create({ data: { ...data, createdAt: this.clock.now() } });
      await tx.programVideo.deleteMany({ where: { programId: saved.id } });
      // El orden de la lista manda, pero siempre dentro de su semana.
      const sorted = videos.toSorted((a, b) => (a.week ?? 0) - (b.week ?? 0));
      await tx.programVideo.createMany({ data: sorted.map((v, position) => ({ programId: saved.id, videoId: v.id, week: v.week, position })) });
      const action = switched ? (data.published ? 'program.published' : 'program.unpublished') : before ? 'program.updated' : 'program.created';
      await audit(tx, { actorId, action, entity: 'Program', entityId: saved.id, before: before ? facts(before) : undefined, after: facts(await this.find(tx, saved.id)) });
      return { id: saved.id };
    });
  }

  /** Los videos quedan en la biblioteca. */
  async remove(actorId: string, id: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const p = await this.lock(tx, id);
      if (p.published) throw fail(409, 'BAD_STATUS', 'Dejá de publicarlo antes de borrarlo.');
      await tx.program.delete({ where: { id } });
      await audit(tx, { actorId, action: 'program.deleted', entity: 'Program', entityId: id, before: facts(p) });
    });
  }

  /** Lo que ve un alumno: solo los videos a los que llega. Un programa sin ninguno no aparece. */
  async library(videoIds: string[]): Promise<LibraryProgramDto[]> {
    const rows = await this.db.program.findMany({
      where: { published: true, videos: { some: { videoId: { in: videoIds } } } }, orderBy: { id: 'desc' },
      include: { videos: { where: { videoId: { in: videoIds } }, orderBy: { position: 'asc' }, select: { videoId: true, week: true } } },
    });
    return rows.map((p) => ({ id: p.id, title: p.title, description: p.description, difficulty: p.difficulty, weeks: p.weeks, videos: p.videos.map((v) => ({ id: v.videoId, week: v.week })) }));
  }
}
