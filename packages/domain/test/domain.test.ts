import { describe, expect, it } from 'vitest';
import { decideRemoval, monthlyChangeCap, parseEmailsCsv, periodAt, pickLicense, summarize } from '../src/index.js';

const ctx = (strategy: 'calendar_month' | 'billing_cycle' | 'rolling_30_days', contractStartsOn = '2026-01-31') => ({
  strategy, contractStartsOn, timeZone: 'America/Montevideo',
});
const iso = (d: Date) => d.toISOString();

describe('tope de rotación', () => {
  it.each([[20, 10], [5, 2], [1, 1], [2, 1], [3, 1]])('%i licencias = %i cambios', (n, cap) => {
    expect(monthlyChangeCap(n)).toBe(cap);
  });
});

describe('período', () => {
  it('mes calendario usa la hora de Uruguay, no UTC', () => {
    // 1/1 01:00 UTC todavía es 31/12 22:00 en Montevideo.
    const p = periodAt(new Date('2027-01-01T01:00:00Z'), ctx('calendar_month'));
    expect(iso(p.countFrom)).toBe('2026-12-01T03:00:00.000Z');
    expect(iso(p.releaseAt)).toBe('2027-01-01T03:00:00.000Z');
  });
  it('ciclo de facturación anclado al 31 no se corre después de febrero', () => {
    expect(iso(periodAt(new Date('2026-03-01T12:00:00Z'), ctx('billing_cycle')).countFrom)).toBe('2026-02-28T03:00:00.000Z');
    expect(iso(periodAt(new Date('2026-04-01T12:00:00Z'), ctx('billing_cycle')).countFrom)).toBe('2026-03-31T03:00:00.000Z');
  });
  it('el instante exacto del cambio ya pertenece al ciclo nuevo', () => {
    const p = periodAt(new Date('2026-02-28T03:00:00Z'), ctx('billing_cycle'));
    expect(iso(p.countFrom)).toBe('2026-02-28T03:00:00.000Z');
  });
  it('30 días corridos', () => {
    const p = periodAt(new Date('2026-12-16T12:00:00Z'), ctx('rolling_30_days'));
    expect(iso(p.releaseAt)).toBe('2027-01-15T12:00:00.000Z');
  });
});

describe('licencias', () => {
  const now = new Date('2026-12-16T12:00:00Z');
  const later = new Date('2027-01-01T03:00:00Z');
  const lic = (id: string, o: Partial<{ firstUsedAt: Date; heldUntil: Date; occupied: boolean }> = {}) =>
    ({ id, firstUsedAt: null, heldUntil: null, occupied: false, ...o });

  it('usa primero las nunca usadas y saltea las retenidas', () => {
    const held = lic('retenida', { firstUsedAt: now, heldUntil: later });
    const free = lic('libre', { firstUsedAt: now });
    expect(pickLicense([held, free, lic('nueva')], now)?.id).toBe('nueva');
    expect(pickLicense([held, free], now)?.id).toBe('libre');
    expect(pickLicense([held], now)).toBeNull();
    expect(pickLicense([held], later)?.id).toBe('retenida');
  });
  it('resume retenidas aparte de las usadas', () => {
    const s = summarize([lic('a', { occupied: true, firstUsedAt: now }), lic('b', { heldUntil: later }), lic('c')], 2, now);
    expect(s).toMatchObject({ contracted: 3, used: 1, held: 1, available: 1, nextReleaseAt: later });
  });
  it('la baja que supera el tope retiene la licencia', () => {
    const base = { contracted: 20, period: { countFrom: now, releaseAt: later }, everSignedIn: true, countNeverSignedIn: true };
    expect(decideRemoval({ ...base, changesUsed: 9 })).toEqual({ countsAsChange: true, heldUntil: null, blockedUntil: later });
    expect(decideRemoval({ ...base, changesUsed: 10 }).heldUntil).toBe(later);
  });
  it('corregir un mail que nunca entró: depende de la configuración', () => {
    const base = { contracted: 20, changesUsed: 10, period: { countFrom: now, releaseAt: later }, everSignedIn: false };
    expect(decideRemoval({ ...base, countNeverSignedIn: true }).countsAsChange).toBe(true);
    expect(decideRemoval({ ...base, countNeverSignedIn: false })).toEqual({ countsAsChange: false, heldUntil: null, blockedUntil: null });
  });
});

describe('CSV', () => {
  it('acepta encabezado, punto y coma, BOM, comillas y repetidos', () => {
    const r = parseEmailsCsv('﻿Nombre;Mail\r\nAna;"ANA@andes.uy"\r\nAna;ana@andes.uy\r\nLuis;luis(at)andes.uy\r\n\r\n');
    expect(r.emails).toEqual(['ana@andes.uy']);
    expect(r.invalid).toEqual([{ line: 4, value: 'Luis;luis(at)andes.uy' }]);
  });
  it('acepta una lista sin encabezado', () => {
    expect(parseEmailsCsv('a@b.uy\nc@d.uy').emails).toEqual(['a@b.uy', 'c@d.uy']);
  });
});
