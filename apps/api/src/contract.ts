export const dateOnly = (d: Date) => d.toISOString().slice(0, 10);

/** `today` es la fecha local (AAAA-MM-DD). El último día del contrato está incluido. */
export function contractInForce(c: { startsOn: Date; endsOn: Date | null; autoRenew: boolean }, today: string): boolean {
  return dateOnly(c.startsOn) <= today && (c.endsOn === null || c.autoRenew || dateOnly(c.endsOn) >= today);
}
