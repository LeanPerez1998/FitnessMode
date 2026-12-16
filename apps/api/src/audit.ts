import { Injectable } from '@nestjs/common';
import type { AuditDto } from '@fz/domain';
import { Db, type Tx } from './db.js';
import { Prisma } from './generated/client.js';

export interface AuditEntry {
  actorId: string | null;
  action: string;
  entity: string;
  entityId: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  reason?: string;
}

/** Recibe la transacción del cambio: si el registro falla, el cambio tampoco queda. */
export const audit = (tx: Tx, entry: AuditEntry) => tx.auditLog.create({ data: entry });

export interface AuditQuery {
  q?: string;
  entity?: string;
  before?: string;
}

@Injectable()
export class AuditService {
  constructor(private readonly db: Db) {}

  async list({ q, entity, before }: AuditQuery): Promise<{ items: AuditDto[]; next: string | null }> {
    const contains = { contains: q, mode: 'insensitive' as const };
    const rows = await this.db.auditLog.findMany({
      where: {
        entity,
        // Los ids son uuid v7: ordenar por id es ordenar por fecha.
        id: before ? { lt: before } : undefined,
        OR: q ? [{ action: contains }, { entityId: contains }, { reason: contains }, { actor: { email: contains } }] : undefined,
      },
      include: { actor: { select: { email: true } } },
      orderBy: { id: 'desc' },
      take: 51,
    });
    const items = rows.slice(0, 50).map((r): AuditDto => ({
      id: r.id, at: r.at.toISOString(), actor: r.actor?.email ?? null, action: r.action, entity: r.entity,
      entityId: r.entityId, before: r.before, after: r.after, reason: r.reason,
    }));
    return { items, next: rows.length > 50 ? items[49]!.id : null };
  }
}
