'use client';
import { LEVELS, type Level, type Me, type Module, type Money } from '@fm/domain';
import useSWR from 'swr';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly fields: Record<string, string> = {}) {
    super(message);
  }
}

export async function api<T = void>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'OFFLINE', 'No hay conexión. Revisá tu internet y probá de nuevo.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.code ?? 'ERROR', data?.code ? data.message : 'Algo falló de nuestro lado. Probá de nuevo.', data?.fields);
  return data as T;
}

export const useApi = <T>(path: string | null) => useSWR<T, ApiError>(path, (p: string) => api<T>(p), { shouldRetryOnError: false });
export const useMe = () => useApi<Me>('/auth/me');

/** Para mostrar u ocultar acciones. Quien decide de verdad es la API. */
export function useCan() {
  const { data: me } = useMe();
  return (module: Module, level: Level) => LEVELS.indexOf(me?.permissions[module] ?? 'NONE') >= LEVELS.indexOf(level);
}

export function homeFor(me: Me): string {
  if (me.mfa !== 'ok') return '/login';
  if (me.roles.includes('ADMIN') || me.roles.includes('SUPPORT')) return '/admin/inicio';
  if (me.companyAdminOf) return '/empresa';
  if (me.roles.includes('TEACHER')) return '/profesor';
  return '/inicio';
}

export const shortDate = (iso: string) => {
  // Las fechas sin hora (contratos) no se corren de día por la zona horaria.
  const d = iso.length === 10 ? new Date(`${iso}T12:00:00`) : new Date(iso);
  return d.toLocaleDateString('es-UY', { day: 'numeric', month: 'short', year: 'numeric' });
};
export const money = ({ currency, amount }: Money) =>
  new Intl.NumberFormat('es-UY', { style: 'currency', currency, currencyDisplay: 'code', minimumFractionDigits: amount.endsWith('.00') ? 0 : 2 }).format(Number(amount));
/** Monto escrito a mano: acepta 1800, 1800,50 y 1.800,50. */
export const decimal = (v: FormDataEntryValue | null) => {
  const s = String(v ?? '').trim();
  return (s.includes(',') ? s.replaceAll('.', '').replace(',', '.') : s) || undefined;
};
export const today = () => new Date().toLocaleDateString('sv');
/** Texto de un campo, o null si quedó vacío. */
export const value = (d: FormData, k: string) => String(d.get(k) ?? '').trim() || null;
export const query = (params: Record<string, string | number | false | null | undefined>) =>
  new URLSearchParams(Object.entries(params).filter(([, v]) => v).map(([k, v]) => [k, String(v)])).toString();
export const dateTime = (iso: string) => new Date(iso).toLocaleString('es-UY', { dateStyle: 'short', timeStyle: 'short' });
