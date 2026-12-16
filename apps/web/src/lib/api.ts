'use client';
import type { Me } from '@fm/domain';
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

export function homeFor(me: Me): string {
  if (me.mfa !== 'ok') return '/login';
  if (me.roles.includes('ADMIN') || me.roles.includes('SUPPORT')) return '/admin/empresas';
  if (me.companyAdminOf) return '/empresa';
  return '/inicio';
}

export const shortDate = (iso: string) => {
  // Las fechas sin hora (contratos) no se corren de día por la zona horaria.
  const d = iso.length === 10 ? new Date(`${iso}T12:00:00`) : new Date(iso);
  return d.toLocaleDateString('es-UY', { day: 'numeric', month: 'short', year: 'numeric' });
};
export const dateTime = (iso: string) => new Date(iso).toLocaleString('es-UY', { dateStyle: 'short', timeStyle: 'short' });
