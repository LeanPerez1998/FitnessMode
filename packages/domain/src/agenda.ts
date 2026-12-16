import { DateTime } from 'luxon';

// --- Horas ---

/** Los horarios se cargan en la hora del negocio: fecha AAAA-MM-DD y hora HH:mm (o 24:00). */
export const instant = (day: string, time: string, timeZone: string): Date => DateTime.fromISO(`${day}T${time}`, { zone: timeZone }).toJSDate();
export const localTime = (at: Date, timeZone: string): string => DateTime.fromJSDate(at, { zone: timeZone }).toFormat('HH:mm');
export const addMinutes = (at: Date, minutes: number): Date => new Date(at.getTime() + minutes * 60_000);
/** 1 es lunes y 7, domingo. */
export const weekdayOf = (day: string): number => DateTime.fromISO(day, { zone: 'utc' }).weekday;

export interface Span {
  startsAt: Date;
  endsAt: Date;
}
/** Una clase que termina a las 19 no choca con otra que empieza a las 19. */
export const overlaps = (a: Span, b: Span): boolean => a.startsAt < b.endsAt && b.startsAt < a.endsAt;

/** Días en que cae una serie semanal, desde el primero hasta `until` incluido. */
export function weeklyDays(from: string, weekdays: number[], until: string): string[] {
  const days: string[] = [];
  for (let d = DateTime.fromISO(from, { zone: 'utc' }); d.toISODate()! <= until; d = d.plus({ days: 1 })) {
    if (weekdays.includes(d.weekday)) days.push(d.toISODate()!);
  }
  return days;
}

// --- Disponibilidad ---

export interface AvailabilityRule {
  weekday: number;
  /** HH:mm. `to` puede ser 24:00. */
  from: string;
  to: string;
}
export interface DayRange {
  startsOn: string;
  /** Último día incluido. */
  endsOn: string;
}

const isOff = (day: string, timeOff: DayRange[]) => timeOff.some((t) => t.startsOn <= day && day <= t.endsOn);

/** Sin horarios cargados no se sabe si puede: `null`. */
export function isAvailable(span: Span, rules: AvailabilityRule[], timeOff: DayRange[], timeZone: string): boolean | null {
  const day = DateTime.fromJSDate(span.startsAt, { zone: timeZone }).toISODate()!;
  if (isOff(day, timeOff)) return false;
  if (!rules.length) return null;
  return rules.some((r) => r.weekday === weekdayOf(day) && instant(day, r.from, timeZone) <= span.startsAt && span.endsAt <= instant(day, r.to, timeZone));
}

/** Horarios libres para pedir una sesión, uno detrás de otro desde el comienzo de cada franja. */
export function freeSlots(opts: {
  days: string[]; minutes: number; rules: AvailabilityRule[]; timeOff: DayRange[]; busy: Span[]; notBefore: Date; timeZone: string;
}): Date[] {
  const slots: Date[] = [];
  for (const day of opts.days) {
    if (isOff(day, opts.timeOff)) continue;
    for (const r of opts.rules.filter((x) => x.weekday === weekdayOf(day)).sort((a, b) => a.from.localeCompare(b.from))) {
      const end = instant(day, r.to, opts.timeZone);
      let startsAt = instant(day, r.from, opts.timeZone);
      while (addMinutes(startsAt, opts.minutes) <= end) {
        const span = { startsAt, endsAt: addMinutes(startsAt, opts.minutes) };
        const clash = opts.busy.filter((b) => overlaps(b, span));
        if (clash.length) {
          // Retoma apenas se libera, redondeado a 15 minutos.
          startsAt = new Date(Math.ceil(Math.max(...clash.map((b) => b.endsAt.getTime())) / 900_000) * 900_000);
          continue;
        }
        if (startsAt >= opts.notBefore) slots.push(startsAt);
        startsAt = span.endsAt;
      }
    }
  }
  return slots;
}

// --- Con qué se paga una reserva ---

/**
 * Algo que cubre un servicio: un plan propio o la licencia de la empresa. En un plan, `left` es el saldo.
 * En una licencia la cantidad se renueva cada mes: `quantity` menos lo usado en el mes de la clase.
 */
export type Cover = { id: string; serviceId: string; from: string; to: string | null } & (
  | { kind: 'PLAN'; left: number | null }
  | { kind: 'COMPANY'; quantity: number | null; usedByMonth: Record<string, number> }
);

/** Lo que queda para una clase de ese día. null: sin límite. */
export function coverLeft(c: Cover, day: string): number | null {
  if (c.kind === 'PLAN') return c.left;
  return c.quantity === null ? null : Math.max(0, c.quantity - (c.usedByMonth[day.slice(0, 7)] ?? 0));
}

export type CoverReason = 'OK' | 'NO_CREDITS' | 'NO_PLAN';

/**
 * Elige con qué cubrir una clase: primero lo que no tiene límite, después la empresa y al final los créditos propios,
 * empezando por los que vencen antes. Se mira el día de la clase, no el de la reserva.
 */
export function pickCover(covers: Cover[], serviceId: string, day: string): { cover: Cover | null; reason: CoverReason } {
  const valid = covers.filter((c) => c.serviceId === serviceId && c.from <= day && (c.to === null || day <= c.to));
  const rank = (c: Cover) => (coverLeft(c, day) === null ? 0 : c.kind === 'COMPANY' ? 1 : 2);
  const [cover] = valid.filter((c) => (coverLeft(c, day) ?? 1) > 0)
    .sort((a, b) => rank(a) - rank(b) || (a.to ?? '9999').localeCompare(b.to ?? '9999') || a.id.localeCompare(b.id));
  return cover ? { cover, reason: 'OK' } : { cover: null, reason: valid.length ? 'NO_CREDITS' : 'NO_PLAN' };
}

/** Hasta cuándo se cancela sin perder el crédito (RF-18). */
export const freeUntil = (startsAt: Date, cancelHours: number): Date => addMinutes(startsAt, -cancelHours * 60);
