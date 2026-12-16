'use client';
import { Notice } from '@/components/ui';
import { dateTime, useApi } from '@/lib/api';

/** Buzón local: en producción la API responde 404 y esta página queda vacía. */
export default function DevInbox() {
  const { data, error } = useApi<{ to: string; subject: string; text: string; at: string; link?: { label: string; url: string } }[]>('/dev/inbox');
  return (
    <main className="stack" style={{ maxWidth: 720, margin: '0 auto', padding: 24 }}>
      <h1>Correo de desarrollo</h1>
      {error && <Notice>No disponible.</Notice>}
      {data?.length === 0 && <p className="card empty">Todavía no se mandó ningún mail.</p>}
      {data?.map((m, i) => <article key={i} className="card"><small>Para {m.to} · {dateTime(m.at)}</small><h2>{m.subject}</h2><p>{m.text}</p>{m.link && <a href={m.link.url}>{m.link.label}</a>}</article>)}
    </main>
  );
}
