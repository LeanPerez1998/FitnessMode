import type { Period } from './period.js';

export interface LicenseSnapshot {
  id: string;
  /** null = nunca se usó: ocuparla es llenado inicial (RQ-16). */
  firstUsedAt: Date | null;
  heldUntil: Date | null;
  occupied: boolean;
}

export interface LicenseSummary {
  contracted: number;
  used: number;
  available: number;
  held: number;
  /** Próxima fecha en que se libera alguna licencia retenida. */
  nextReleaseAt: Date | null;
  changesUsed: number;
  changesAllowed: number;
}

/** RQ-12: la mitad de las licencias, hacia abajo, con mínimo de 1. */
export function monthlyChangeCap(contracted: number): number {
  return Math.max(1, Math.floor(contracted / 2));
}

const isHeld = (l: LicenseSnapshot, now: Date) => l.heldUntil !== null && l.heldUntil > now;

export function summarize(licenses: LicenseSnapshot[], changesUsed: number, now: Date): LicenseSummary {
  const held = licenses.filter((l) => !l.occupied && isHeld(l, now));
  const used = licenses.filter((l) => l.occupied).length;
  const releases = held.map((l) => l.heldUntil!.getTime());
  return {
    contracted: licenses.length,
    used,
    held: held.length,
    available: licenses.length - used - held.length,
    nextReleaseAt: releases.length ? new Date(Math.min(...releases)) : null,
    changesUsed,
    changesAllowed: monthlyChangeCap(licenses.length),
  };
}

/** Licencia para un alta: primero las nunca usadas, después las libres. null = no hay (RQ-09). */
export function pickLicense(licenses: LicenseSnapshot[], now: Date): LicenseSnapshot | null {
  const open = licenses.filter((l) => !l.occupied && !isHeld(l, now));
  return open.find((l) => l.firstUsedAt === null) ?? open[0] ?? null;
}

export interface RemovalDecision {
  countsAsChange: boolean;
  /** La licencia no se puede reasignar hasta esta fecha (RQ-14). */
  heldUntil: Date | null;
  /** Este mail no puede volver a esta empresa hasta esta fecha (RQ-11). */
  blockedUntil: Date | null;
}

/** La baja siempre se permite (RQ-10); acá solo se deciden sus consecuencias. */
export function decideRemoval(input: {
  contracted: number;
  changesUsed: number;
  period: Period;
  everSignedIn: boolean;
  /** RQ-13 tal cual = true. En false, corregir un mail que nunca entró no cuesta un cambio. */
  countNeverSignedIn: boolean;
}): RemovalDecision {
  if (!input.everSignedIn && !input.countNeverSignedIn) {
    return { countsAsChange: false, heldUntil: null, blockedUntil: null };
  }
  const overCap = input.changesUsed + 1 > monthlyChangeCap(input.contracted);
  return {
    countsAsChange: true,
    heldUntil: overCap ? input.period.releaseAt : null,
    blockedUntil: input.period.releaseAt,
  };
}
