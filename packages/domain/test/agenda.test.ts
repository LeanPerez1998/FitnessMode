import { describe, expect, it } from 'vitest';
import { freeSlots, instant, isAvailable, localTime, pickCover, weeklyDays, type Cover } from '../src/index.js';

const zone = 'America/Montevideo';
const at = (day: string, time: string) => instant(day, time, zone);
const span = (day: string, from: string, to: string) => ({ startsAt: at(day, from), endsAt: at(day, to) });

describe('agenda', () => {
  it('la serie cae en los días elegidos, con el último incluido', () => {
    expect(weeklyDays('2026-12-16', [3, 5], '2026-12-25')).toEqual(['2026-12-16', '2026-12-18', '2026-12-23', '2026-12-25']);
  });

  it('la hora local se mantiene aunque cambie el horario de verano', () => {
    for (const day of ['2027-03-27', '2027-03-29']) expect(localTime(instant(day, '19:00', 'Europe/Madrid'), 'Europe/Madrid')).toBe('19:00');
  });

  it('disponibilidad: dentro, fuera, de licencia y sin cargar', () => {
    const rules = [{ weekday: 5, from: '18:00', to: '24:00' }];
    expect(isAvailable(span('2026-12-18', '18:00', '19:00'), rules, [], zone)).toBe(true);
    expect(isAvailable({ startsAt: at('2026-12-18', '23:00'), endsAt: at('2026-12-19', '00:00') }, rules, [], zone)).toBe(true);
    expect(isAvailable(span('2026-12-18', '17:30', '18:30'), rules, [], zone)).toBe(false);
    expect(isAvailable(span('2026-12-18', '18:00', '19:00'), rules, [{ startsOn: '2026-12-18', endsOn: '2026-12-18' }], zone)).toBe(false);
    expect(isAvailable(span('2026-12-18', '18:00', '19:00'), [], [], zone)).toBeNull();
  });

  it('los horarios libres esquivan lo ocupado y lo que ya pasó', () => {
    const slots = freeSlots({
      days: ['2026-12-18'], minutes: 45, rules: [{ weekday: 5, from: '09:00', to: '13:00' }], timeOff: [], busy: [span('2026-12-18', '10:00', '10:50')],
      notBefore: at('2026-12-18', '09:30'), timeZone: zone,
    });
    expect(slots.map((s) => localTime(s, zone))).toEqual(['11:00', '11:45']);
  });

  it('elige con qué pagar: sin límite, empresa, y después lo que vence antes', () => {
    const plan = (id: string, left: number | null, to: string): Cover => ({ kind: 'PLAN', id, serviceId: 's', from: '2026-12-01', to, left });
    const company: Cover = { kind: 'COMPANY', id: 'c', serviceId: 's', from: '2026-01-01', to: null, quantity: 2, usedByMonth: { '2026-12': 2 } };
    const covers = [plan('late', 3, '2027-01-30'), plan('soon', 1, '2027-01-10'), company];
    expect(pickCover(covers, 's', '2026-12-20').cover?.id).toBe('soon');
    expect(pickCover(covers, 's', '2027-01-05').cover?.id).toBe('c');
    expect(pickCover([...covers, plan('free', null, '2027-01-30')], 's', '2026-12-20').cover?.id).toBe('free');
    expect(pickCover([plan('x', 0, '2026-12-30')], 's', '2026-12-20').reason).toBe('NO_CREDITS');
    expect(pickCover(covers, 's', '2025-11-20').reason).toBe('NO_PLAN');
    expect(pickCover(covers, 'otro', '2026-12-20').reason).toBe('NO_PLAN');
  });
});
