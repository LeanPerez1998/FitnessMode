import { Injectable } from '@nestjs/common';
import type { Currency, PackageDto, PriceDto, ServiceDto, ServiceKind, Visibility } from '@fm/domain';
import { audit } from './audit.js';
import { asDate, dateOnly } from './contract.js';
import { Db, isUniqueViolation, type Tx } from './db.js';
import type { Prisma } from './generated/client.js';
import { fail } from './http.js';
import { PlansService } from './plans.service.js';

export interface ServiceInput {
  name: string;
  description: string | null;
  kind: ServiceKind;
  discipline: string | null;
  durationMin: number | null;
  capacity: number | null;
  active: boolean;
}
export interface PackageInput {
  name: string;
  description: string | null;
  base: boolean;
  validityDays: number;
  visibility: Visibility;
  companyId: string | null;
  featured: boolean;
  active: boolean;
  items: { serviceId: string; quantity: number | null }[];
}

const packageInclude = {
  items: { include: { service: true }, orderBy: { service: { name: 'asc' } } },
  prices: { orderBy: { validFrom: 'desc' } },
  company: { select: { id: true, name: true } },
} satisfies Prisma.PackageInclude;

const duplicateName = (what: string) => (e: unknown): never => {
  if (isUniqueViolation(e)) throw fail(409, 'DUPLICATE', `Ya hay un ${what} con ese nombre.`);
  throw e;
};
const includes = (items: { quantity: number | null; name: string }[]) => items.map((i) => `${i.quantity ?? 'sin límite'} ${i.name}`).join(' + ');

@Injectable()
export class CatalogService {
  constructor(private readonly db: Db, private readonly plans: PlansService) {}

  // --- Servicios ---

  async services(): Promise<ServiceDto[]> {
    return this.db.service.findMany({ omit: { createdAt: true }, orderBy: [{ active: 'desc' }, { name: 'asc' }] });
  }

  async saveService(id: string | null, input: ServiceInput, actorId: string): Promise<{ id: string }> {
    const data = { ...input, durationMin: input.kind === 'ON_DEMAND' ? null : input.durationMin, capacity: input.kind === 'GROUP_LIVE' ? input.capacity : null };
    const facts = (x: ServiceInput) => ({ name: x.name, kind: x.kind, durationMin: x.durationMin, capacity: x.capacity, active: x.active });
    return this.db.$transaction(async (tx) => {
      const before = id ? await tx.service.findUnique({ where: { id } }) : null;
      if (id && !before) throw fail(404, 'NOT_FOUND', 'No encontramos ese servicio.');
      if (before?.active && !data.active) {
        const used = await tx.package.findMany({ where: { active: true, items: { some: { serviceId: before.id } } }, select: { name: true } });
        if (used.length) throw fail(409, 'IN_USE', `Está en paquetes activos: ${used.map((p) => p.name).join(', ')}. Sacalo de ahí primero.`);
      }
      const s = id ? await tx.service.update({ where: { id }, data }) : await tx.service.create({ data });
      await audit(tx, { actorId, action: id ? 'service.updated' : 'service.created', entity: 'Service', entityId: s.id, before: before ? facts(before) : undefined, after: facts(data) });
      return { id: s.id };
    }).catch(duplicateName('servicio'));
  }

  // --- Paquetes ---

  async packages(): Promise<PackageDto[]> {
    const today = this.plans.today();
    const month = asDate(`${today.slice(0, 7)}-01`);
    const count = async (where: Prisma.PlanWhereInput) =>
      new Map((await this.db.plan.groupBy({ by: ['packageId'], where, _count: { _all: true } })).map((r) => [r.packageId, r._count._all]));
    const [rows, active, sold, canceled] = await Promise.all([
      this.db.package.findMany({ include: packageInclude, orderBy: [{ active: 'desc' }, { position: 'asc' }, { id: 'asc' }] }),
      count({ endedAt: null, startsOn: { lte: asDate(today) }, endsOn: { gte: asDate(today) } }),
      count({ payment: { status: 'APPROVED', paidOn: { gte: month } } }),
      count({ endedAt: { gte: month } }),
    ]);
    return rows.map((p): PackageDto => {
      const prices = p.prices.map((x): PriceDto => ({ currency: x.currency, amount: x.amount.toFixed(2), validFrom: dateOnly(x.validFrom) }));
      const current = (c: Currency) => prices.find((x) => x.currency === c && x.validFrom <= today);
      return {
        id: p.id, name: p.name, description: p.description, base: p.base, validityDays: p.validityDays, visibility: p.visibility, company: p.company,
        featured: p.featured, active: p.active,
        items: p.items.map((i) => ({ serviceId: i.serviceId, name: i.service.name, kind: i.service.kind, quantity: i.quantity })),
        prices: [current('UYU'), current('USD')].filter((x) => x !== undefined),
        upcomingPrices: prices.filter((x) => x.validFrom > today).reverse(),
        stats: { active: active.get(p.id) ?? 0, soldThisMonth: sold.get(p.id) ?? 0, canceledThisMonth: canceled.get(p.id) ?? 0 },
      };
    });
  }

  private async checkItems(tx: Tx, input: PackageInput) {
    const services = await tx.service.findMany({ where: { id: { in: input.items.map((i) => i.serviceId) } } });
    if (services.length !== input.items.length) throw fail(400, 'BAD_ITEMS', 'Hay un servicio repetido o que ya no existe.');
    return input.items.map((i) => {
      const s = services.find((x) => x.id === i.serviceId)!;
      if (input.active && !s.active) throw fail(409, 'SERVICE_INACTIVE', `${s.name} no está activo.`);
      // La biblioteca se da por vigencia, no por cantidad.
      return { serviceId: s.id, name: s.name, quantity: s.kind === 'ON_DEMAND' ? null : i.quantity };
    });
  }

  async savePackage(id: string | null, input: PackageInput & { prices?: Partial<Record<Currency, string>> }, actorId: string): Promise<{ id: string }> {
    const { items: _, prices = {}, ...data } = input;
    const facts = (x: Omit<PackageInput, 'items'>, includes: string) =>
      ({ name: x.name, includes, validityDays: x.validityDays, visibility: x.visibility, base: x.base, active: x.active });
    return this.db.$transaction(async (tx) => {
      const before = id ? await tx.package.findUnique({ where: { id }, include: packageInclude }) : null;
      if (id && !before) throw fail(404, 'NOT_FOUND', 'No encontramos ese paquete.');
      const checked = await this.checkItems(tx, input);
      const items = { create: checked.map(({ serviceId, quantity }) => ({ serviceId, quantity })) };
      if (id) await tx.packageItem.deleteMany({ where: { packageId: id } });
      const validFrom = asDate(this.plans.today());
      const p = id
        ? await tx.package.update({ where: { id }, data: { ...data, items } })
        : await tx.package.create({
          data: {
            ...data, items, position: await tx.package.count(),
            prices: { create: (Object.entries(prices) as [Currency, string][]).map(([currency, amount]) => ({ currency, amount, validFrom })) },
          },
        });
      await audit(tx, {
        actorId, action: id ? 'package.updated' : 'package.created', entity: 'Package', entityId: p.id,
        before: before ? facts(before, includes(before.items.map((i) => ({ quantity: i.quantity, name: i.service.name })))) : undefined,
        after: { ...facts(input, includes(checked)), ...prices },
      });
      return { id: p.id };
    }).catch(duplicateName('paquete'));
  }

  /** RF-94: el precio nuevo rige desde la fecha elegida y no toca lo ya vendido. */
  async setPrice(id: string, { currency, amount, validFrom }: PriceDto, actorId: string): Promise<void> {
    if (validFrom < this.plans.today()) throw fail(400, 'INVALID', 'Fecha inválida', { fields: { validFrom: 'Elegí una fecha desde hoy' } });
    await this.db.$transaction(async (tx) => {
      const p = await tx.package.findUnique({
        where: { id }, include: { prices: { where: { currency, validFrom: { lte: asDate(validFrom) } }, orderBy: { validFrom: 'desc' }, take: 1 } },
      });
      if (!p) throw fail(404, 'NOT_FOUND', 'No encontramos ese paquete.');
      const key = { packageId: id, currency, validFrom: asDate(validFrom) };
      await tx.packagePrice.upsert({ where: { packageId_currency_validFrom: key }, create: { ...key, amount }, update: { amount } });
      await audit(tx, {
        actorId, action: 'package.price_changed', entity: 'Package', entityId: id,
        before: p.prices[0] ? { currency, amount: p.prices[0].amount.toFixed(2) } : undefined, after: { name: p.name, currency, amount, validFrom },
      });
    });
  }

  async reorder(ids: string[], actorId: string): Promise<void> {
    await this.db.$transaction(async (tx) => {
      for (const [position, id] of ids.entries()) await tx.package.updateMany({ where: { id }, data: { position } });
      await audit(tx, { actorId, action: 'package.reordered', entity: 'Package', entityId: '-' });
    });
  }
}
