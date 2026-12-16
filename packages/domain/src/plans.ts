/** Suma días a una fecha AAAA-MM-DD, sin horas ni zonas de por medio. */
export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export interface PlanDates {
  startsOn: string;
  /** Último día incluido. */
  endsOn: string;
  ended: boolean;
}
export type PlanState = 'ACTIVE' | 'UPCOMING' | 'EXPIRED' | 'CANCELED';

/** El vencimiento se calcula por fecha: no hay una tarea que marque planes como vencidos. */
export function planState(p: PlanDates, today: string): PlanState {
  if (p.ended) return 'CANCELED';
  if (p.endsOn < today) return 'EXPIRED';
  return p.startsOn > today ? 'UPCOMING' : 'ACTIVE';
}

/**
 * Solo puede haber un plan base vigente. Uno nuevo empieza hoy o, si ya hay otro, al día siguiente
 * de que termine: quien renueva antes de tiempo no pierde días.
 */
export function nextStart(basePlans: PlanDates[], today: string): string {
  const last = basePlans.filter((p) => !p.ended && p.endsOn >= today).map((p) => p.endsOn).sort().at(-1);
  return last ? addDays(last, 1) : today;
}

/** Los últimos 8 dígitos: así 099 123 456 y +598 99 123 456 son el mismo teléfono. */
export function phoneKey(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  return digits.length < 6 ? null : digits.slice(-8);
}
