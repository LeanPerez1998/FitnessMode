import { Injectable } from '@nestjs/common';
import { MODULES, type Level, type Module, type StaffRole, type TeamDto } from '@fm/domain';
import { audit } from './audit.js';
import { AuthService } from './auth.service.js';
import { Db, type Tx } from './db.js';
import type { Role } from './generated/client.js';
import { fail } from './http.js';
import { Mailer } from './mail.js';

const STAFF: Role[] = ['ADMIN', 'SUPPORT'];
const inTeam = { roles: { some: { role: { in: STAFF } } } };
const roleOf = (u: { roles: { role: Role }[] }): StaffRole => (u.roles.some((r) => r.role === 'ADMIN') ? 'ADMIN' : 'SUPPORT');

/** RF-120 y RF-121. Solo para administradores: quien pudiera editar roles podría darse cualquier permiso. */
@Injectable()
export class TeamService {
  constructor(private readonly db: Db, private readonly auth: AuthService, private readonly mailer: Mailer) {}

  async get(): Promise<TeamDto> {
    const [users, rows] = await Promise.all([
      this.db.user.findMany({ where: inTeam, include: { roles: true }, orderBy: { id: 'asc' } }),
      this.db.rolePermission.findMany({ where: { role: 'SUPPORT' } }),
    ]);
    return {
      members: users.map((u) => ({ id: u.id, email: u.email, name: u.name, role: roleOf(u), pending: u.status === 'INVITED', mfa: u.totpConfirmedAt !== null })),
      support: Object.fromEntries(MODULES.map((m) => [m, rows.find((r) => r.module === m)?.level ?? 'NONE'])) as Record<Module, Level>,
    };
  }

  /** Si ya está en el equipo y no activó su cuenta, vuelve a mandar la invitación. */
  async invite(email: string, role: StaffRole, actorId: string): Promise<{ emailSent: boolean }> {
    await this.auth.limit(`invite:${email}`, 5, 60 * 60_000);
    const mail = await this.db.$transaction(async (tx) => {
      const existing = await tx.user.findFirst({ where: { email, ...inTeam }, include: { roles: true } });
      if (existing && (existing.status !== 'INVITED' || roleOf(existing) !== role)) throw fail(409, 'DUPLICATE', 'Ya es parte del equipo.');
      const r = await this.auth.inviteUser(tx, email, role, 'Te sumaron al equipo que administra FitnessMode.');
      if (!existing) await audit(tx, { actorId, action: 'user.role_granted', entity: 'User', entityId: r.user.id, after: { email, role } });
      return r.mail;
    });
    return { emailSent: await this.mailer.send(mail) };
  }

  /** Bloquea a todos los administradores: dos que se sacan mutuamente no pueden dejar el portal sin nadie. */
  private async member(tx: Tx, id: string, actorId: string) {
    if (id === actorId) throw fail(409, 'SELF', 'No podés cambiar tu propio acceso. Pedíselo a otro administrador.');
    const admins = await tx.$queryRaw<{ userId: string }[]>`SELECT "userId" FROM "UserRole" WHERE "role" = 'ADMIN' ORDER BY "userId" FOR UPDATE`;
    if (!admins.some((a) => a.userId === actorId)) throw fail(403, 'FORBIDDEN', 'No tenés permiso para hacer esto.');
    const u = await tx.user.findFirst({ where: { id, ...inTeam }, include: { roles: true } });
    if (!u) throw fail(404, 'NOT_FOUND', 'Esa persona ya no está en el equipo.');
    return u;
  }

  /** role null: sale del equipo, pero conserva su cuenta si además entrena o administra una empresa. */
  async setRole(id: string, role: StaffRole | null, reason: string, actorId: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const u = await this.member(tx, id, actorId);
      await tx.userRole.deleteMany({ where: { userId: id, role: { in: STAFF } } });
      if (role) {
        await tx.userRole.create({ data: { userId: id, role } });
      } else {
        await this.auth.revokeSessions(tx, id);
        if (u.roles.every((r) => STAFF.includes(r.role))) await tx.emailToken.updateMany({ where: { userId: id, usedAt: null }, data: { usedAt: new Date() } });
      }
      await audit(tx, {
        actorId, action: role ? 'user.role_changed' : 'user.role_removed', entity: 'User', entityId: id, reason,
        before: { role: roleOf(u) }, after: { email: u.email, ...(role && { role }) },
      });
    });
  }

  async resetMfa(id: string, reason: string, actorId: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const u = await this.member(tx, id, actorId);
      await tx.user.update({ where: { id }, data: { totpSecret: null, totpConfirmedAt: null } });
      await this.auth.revokeSessions(tx, id);
      await audit(tx, { actorId, action: 'user.mfa_reset', entity: 'User', entityId: id, after: { email: u.email }, reason });
    });
  }

  async setSupport(levels: Partial<Record<Module, Level>>, actorId: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      const before = new Map((await tx.rolePermission.findMany({ where: { role: 'SUPPORT' } })).map((r) => [r.module, r.level]));
      const changed = (Object.entries(levels) as [Module, Level][]).filter(([m, l]) => (before.get(m) ?? 'NONE') !== l);
      if (!changed.length) return;
      for (const [module, level] of changed) {
        await tx.rolePermission.upsert({ where: { role_module: { role: 'SUPPORT', module } }, create: { role: 'SUPPORT', module, level }, update: { level } });
      }
      await audit(tx, {
        actorId, action: 'role.permissions_changed', entity: 'Role', entityId: 'SUPPORT',
        before: Object.fromEntries(changed.map(([m]) => [m, before.get(m) ?? 'NONE'])), after: Object.fromEntries(changed),
      });
    });
  }
}
