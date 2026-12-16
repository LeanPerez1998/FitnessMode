import { addDays, weekdayOf } from '@fm/domain';

/** Sin zona, usa la del dispositivo: cada alumno ve su hora local. El equipo y los profesores ven la del negocio. */
export const clock = (iso: string, timeZone?: string) => new Date(iso).toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone });
export const dayOf = (iso: string | Date, timeZone?: string) => new Date(iso).toLocaleDateString('sv', { timeZone });
export const monday = (day: string) => addDays(day, 1 - weekdayOf(day));
export const minutesBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 60_000);
/** "jue 17 dic" y parecidos, a partir de una fecha sin hora. */
export const dayName = (day: string, options: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }) =>
  new Date(`${day}T12:00:00`).toLocaleDateString('es-UY', options);
export const whenLabel = (startsAt: string, endsAt: string, timeZone?: string) => `${dayName(dayOf(startsAt, timeZone))}, de ${clock(startsAt, timeZone)} a ${clock(endsAt, timeZone)}`;
