import type { Prisma } from './generated/client.js';

export const dateOnly = (d: Date) => d.toISOString().slice(0, 10);
export const asDate = (day: string) => new Date(`${day}T00:00:00Z`);

/** `today` es la fecha local (AAAA-MM-DD). El último día del contrato está incluido. */
export function contractInForce(c: { startsOn: Date; endsOn: Date | null; autoRenew: boolean }, today: string): boolean {
  return dateOnly(c.startsOn) <= today && (c.endsOn === null || c.autoRenew || dateOnly(c.endsOn) >= today);
}

/** La misma regla, como filtro de consulta. */
export const contractWhere = (today: string): Prisma.ContractWhereInput => ({
  startsOn: { lte: asDate(today) }, OR: [{ endsOn: null }, { autoRenew: true }, { endsOn: { gte: asDate(today) } }],
});
