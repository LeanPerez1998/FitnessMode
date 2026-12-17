'use client';
import { LIVE_CLOSES, LIVE_OPENS, type EventKind } from '@fm/domain';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useMe } from '@/lib/api';

export function useNow(ms: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** Aparece desde 15 minutos antes. Quién puede entrar lo decide la API. */
export function LiveLink({ event: e }: { event: { id: string; kind: EventKind; startsAt: string; endsAt: string } }) {
  const { data: me } = useMe();
  const now = useNow(20_000);
  if (!me?.live || e.kind === 'CALL' || now < Date.parse(e.startsAt) - LIVE_OPENS * 60_000 || now >= Date.parse(e.endsAt) + LIVE_CLOSES * 60_000) return null;
  return <Link className="btn live-link" href={`/en-vivo/${e.id}`}><i aria-hidden="true" />Entrar a la {e.kind === 'CLASS' ? 'clase' : 'sesión'}</Link>;
}
