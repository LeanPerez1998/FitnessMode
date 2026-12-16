import { DateTime } from 'luxon';

/**
 * P-01: "mes siguiente" todavía no está definido. Todo el sistema pregunta acá,
 * así que cambiar la interpretación es cambiar LICENSE_PERIOD y nada más.
 */
export const PERIOD_STRATEGIES = ['calendar_month', 'billing_cycle', 'rolling_30_days'] as const;
export type PeriodStrategy = (typeof PERIOD_STRATEGIES)[number];

export interface PeriodContext {
  strategy: PeriodStrategy;
  timeZone: string;
  /** Inicio del contrato (AAAA-MM-DD). Solo lo usa billing_cycle. */
  contractStartsOn: string;
}

export interface Period {
  /** Las bajas desde este instante cuentan para el tope. */
  countFrom: Date;
  /** Cuándo se libera lo que se retiene o bloquea por una baja hecha ahora. */
  releaseAt: Date;
}

export function periodAt(now: Date, ctx: PeriodContext): Period {
  const local = DateTime.fromJSDate(now, { zone: ctx.timeZone });
  switch (ctx.strategy) {
    case 'calendar_month': {
      const start = local.startOf('month');
      return { countFrom: start.toJSDate(), releaseAt: start.plus({ months: 1 }).toJSDate() };
    }
    case 'billing_cycle': {
      const anchor = DateTime.fromISO(ctx.contractStartsOn, { zone: ctx.timeZone }).startOf('day');
      // Siempre se suma desde el ancla: así un contrato del día 31 no se corre al 28 para siempre.
      let n = Math.floor(local.diff(anchor, 'months').months);
      while (anchor.plus({ months: n }) > local) n--;
      while (anchor.plus({ months: n + 1 }) <= local) n++;
      return {
        countFrom: anchor.plus({ months: n }).toJSDate(),
        releaseAt: anchor.plus({ months: n + 1 }).toJSDate(),
      };
    }
    case 'rolling_30_days':
      return {
        countFrom: local.minus({ days: 30 }).toJSDate(),
        releaseAt: local.plus({ days: 30 }).toJSDate(),
      };
  }
}

export function localDate(now: Date, timeZone: string): string {
  return DateTime.fromJSDate(now, { zone: timeZone }).toISODate()!;
}
