import { Inject, Injectable } from '@nestjs/common';
import { localDate, type AvailabilityRule, type TeacherDto } from '@fm/domain';
import { audit } from './audit.js';
import { AuthService } from './auth.service.js';
import { CONFIG, type Config } from './config.js';
import { asDate, dateOnly } from './contract.js';
import { Clock, Db, type Tx } from './db.js';
import type { Prisma } from './generated/client.js';
import { fail } from './http.js';
import { Mailer } from './mail.js';

export interface TeacherInput {
  name: string;
  bio: string | null;
  disciplines: string[];
  serviceIds: string[];
  active: boolean;
}

const include = {
  user: true, services: { include: { service: { omit: { createdAt: true } } }, orderBy: { service: { name: 'asc' } } }, availability: { orderBy: [{ weekday: 'asc' }, { from: 'asc' }] }, timeOff: { orderBy: { startsOn: 'asc' } },
} satisfies Prisma.TeacherInclude;

@Injectable()
export class TeachersService {
  constructor(
    private readonly db: Db, private readonly auth: AuthService, private readonly mailer: Mailer, private readonly clock: Clock, @Inject(CONFIG) private readonly config: Config,
  ) {}

  private today = () => localDate(this.clock.now(), this.config.TIME_ZONE);
  private upcoming = (tx: Tx, hostId: string) => tx.event.count({ where: { hostId, kind: { not: 'CALL' }, status: { not: 'CANCELED' }, startsAt: { gt: this.clock.now() } } });

  async list(id?: string): Promise<TeacherDto[]> {
    const rows = await this.db.teacher.findMany({ where: { userId: id }, include, orderBy: [{ active: 'desc' }, { user: { name: 'asc' } }] });
    return Promise.all(rows.map(async (t): Promise<TeacherDto> => ({
      id: t.userId, email: t.user.email, name: t.user.name, pending: t.user.status === 'INVITED', active: t.active, bio: t.bio, disciplines: t.disciplines,
      services: t.services.map((s) => s.service), availability: t.availability.map(({ weekday, from, to }) => ({ weekday, from, to })),
      timeOff: t.timeOff.filter((x) => dateOnly(x.endsOn) >= this.today()).map((x) => ({ id: x.id, startsOn: dateOnly(x.startsOn), endsOn: dateOnly(x.endsOn), note: x.note })),
      upcoming: await this.upcoming(this.db, t.userId),
    })));
  }

  async get(id: string): Promise<TeacherDto> {
    const [t] = await this.list(id);
    if (!t) throw fail(404, 'NOT_FOUND', 'No encontramos a ese profesor.');
    return t;
  }

  private async setServices(tx: Tx, teacherId: string, serviceIds: string[]) {
    if (await tx.service.count({ where: { id: { in: serviceIds }, kind: { not: 'ON_DEMAND' } } }) !== new Set(serviceIds).size) throw fail(400, 'BAD_ITEMS', 'Hay un servicio que ya no existe.');
    await tx.teacherService.deleteMany({ where: { teacherId } });
    await tx.teacherService.createMany({ data: [...new Set(serviceIds)].map((serviceId) => ({ teacherId, serviceId })) });
  }

  async invite(input: TeacherInput & { email: string }, actorId: string): Promise<{ id: string; emailSent: boolean }> {
    const { id, mail } = await this.db.$transaction(async (tx) => {
      if (await tx.teacher.findFirst({ where: { user: { email: input.email } } })) throw fail(409, 'DUPLICATE', 'Ya hay un profesor con ese mail.');
      const { user, mail } = await this.auth.inviteUser(tx, input.email, 'TEACHER', 'Te sumaron como profesor de FitnessMode.');
      await tx.user.updateMany({ where: { id: user.id, name: null }, data: { name: input.name } });
      await tx.teacher.create({ data: { userId: user.id, bio: input.bio, disciplines: input.disciplines } });
      await this.setServices(tx, user.id, input.serviceIds);
      await audit(tx, { actorId, action: 'teacher.created', entity: 'User', entityId: user.id, after: { email: input.email, name: input.name } });
      return { id: user.id, mail };
    });
    return { id, emailSent: await this.mailer.send(mail) };
  }

  async resendInvite(id: string): Promise<{ emailSent: boolean }> {
    const t = await this.db.teacher.findUnique({ where: { userId: id }, include: { user: true } });
    if (t?.user.status !== 'INVITED') throw fail(409, 'ALREADY_ACTIVE', 'Ya activó su cuenta.');
    await this.auth.limit(`invite:${t.user.email}`, 5, 60 * 60_000);
    return { emailSent: await this.mailer.send(await this.db.$transaction((tx) => this.auth.inviteMail(tx, t.user, 'Te sumaron como profesor de FitnessMode.'))) };
  }

  /** Para desactivar a alguien no puede tener clases por dar: nadie quedaría a cargo. */
  async update(id: string, input: TeacherInput, actorId: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      // Mismo bloqueo que al crear una clase: no se le puede asignar una mientras se desactiva.
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const t = await tx.teacher.findUnique({ where: { userId: id }, include: { user: true } });
      if (!t) throw fail(404, 'NOT_FOUND', 'No encontramos a ese profesor.');
      if (t.active && !input.active) {
        const n = await this.upcoming(tx, id);
        if (n) throw fail(409, 'HAS_CLASSES', `Tiene ${n} ${n === 1 ? 'clase o sesión' : 'clases o sesiones'} por dar. Asignalas a otra persona o cancelalas primero.`);
        await tx.userRole.deleteMany({ where: { userId: id, role: 'TEACHER' } });
        await this.auth.revokeSessions(tx, id);
      } else if (!t.active && input.active) await tx.userRole.create({ data: { userId: id, role: 'TEACHER' } });
      await tx.user.update({ where: { id }, data: { name: input.name } });
      await tx.teacher.update({ where: { userId: id }, data: { bio: input.bio, disciplines: input.disciplines, active: input.active } });
      await this.setServices(tx, id, input.serviceIds);
      await audit(tx, {
        actorId, action: 'teacher.updated', entity: 'User', entityId: id,
        before: { name: t.user.name, active: t.active, disciplines: t.disciplines.join(', ') }, after: { email: t.user.email, name: input.name, active: input.active, disciplines: input.disciplines.join(', ') },
      });
    });
  }

  async setBio(id: string, bio: string | null): Promise<void> {
    await this.db.teacher.update({ where: { userId: id }, data: { bio } });
  }

  /** RF-27. Reemplaza la semana completa. No toca las clases ya agendadas. */
  async setAvailability(teacherId: string, rules: AvailabilityRule[]): Promise<void> {
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${teacherId}::uuid FOR UPDATE`;
      if (!(await tx.teacher.findUnique({ where: { userId: teacherId } }))) throw fail(404, 'NOT_FOUND', 'No encontramos a ese profesor.');
      await tx.availability.deleteMany({ where: { teacherId } });
      await tx.availability.createMany({ data: rules.map((r) => ({ ...r, teacherId })) });
    });
  }

  /** Devuelve cuántas clases tiene esos días, para avisarle que pida reemplazo. */
  async addTimeOff(teacherId: string, input: { startsOn: string; endsOn: string; note: string | null }): Promise<{ affected: number }> {
    if (input.startsOn < this.today()) throw fail(400, 'INVALID', 'Fecha inválida', { fields: { startsOn: 'Elegí una fecha desde hoy' } });
    await this.get(teacherId);
    await this.db.timeOff.create({ data: { teacherId, startsOn: asDate(input.startsOn), endsOn: asDate(input.endsOn), note: input.note } });
    const rows = await this.db.event.findMany({ where: { hostId: teacherId, status: { not: 'CANCELED' }, startsAt: { gt: this.clock.now() } }, select: { startsAt: true } });
    const days = rows.map((e) => localDate(e.startsAt, this.config.TIME_ZONE));
    return { affected: days.filter((d) => input.startsOn <= d && d <= input.endsOn).length };
  }

  async removeTimeOff(teacherId: string, id: string): Promise<void> {
    await this.db.timeOff.deleteMany({ where: { id, teacherId } });
  }
}
