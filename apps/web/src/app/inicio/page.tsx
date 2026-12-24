'use client';
import { addDays, type AgendaItemDto, type LibraryDto, type MyBookingDto } from '@fm/domain';
import Link from 'next/link';
import { useState } from 'react';
import { LiveLink } from '@/components/live-link';
import { VideoGrid } from '@/components/library';
import { ClassModal, ClassRow, StudentShell } from '@/components/student';
import { Notice, Pill } from '@/components/ui';
import { query, shortDate, useApi, useMe } from '@/lib/api';
import { dayOf, whenLabel } from '@/lib/time';

export default function Home() {
  return <StudentShell><Student /></StudentShell>;
}

function Student() {
  const { data: me, mutate: refreshMe } = useMe();
  const student = me?.roles.includes('STUDENT');
  const today = dayOf(new Date());
  const at = (d: string) => new Date(`${d}T00:00:00`).toISOString();
  const classes = useApi<AgendaItemDto[]>(student ? `/agenda?${query({ from: at(today), to: at(addDays(today, 1)) })}` : null);
  const mine = useApi<MyBookingDto[]>(student ? '/agenda/mine' : null);
  const library = useApi<LibraryDto>(student && me?.videos ? '/library' : null);
  const [open, setOpen] = useState<string>();
  if (!me) return null;
  const { active, companyName, planName } = me.access;
  const next = mine.data?.find((b) => b.status === 'BOOKED');
  const videos = library.data?.items ?? [];
  const watching = videos.filter((v) => v.position > 0).sort((a, b) => b.watchedAt!.localeCompare(a.watchedAt!));
  const item = classes.data?.find((c) => c.id === open);
  return (
    <div className="stack">
      <h1>Hola{me.name ? `, ${me.name}` : ''}</h1>
      {next && (
        <Link className="card" href="/agenda" style={{ gap: 6 }}>
          <span className="muted">Tu próxima clase</span><h2>{next.title}</h2><span className="date">{whenLabel(next.startsAt, next.endsAt)}, con {next.teacher}</span>
        </Link>
      )}
      {next && <LiveLink event={{ ...next, id: next.eventId }} />}
      {!active && <Notice tone="info">No tenés un plan activo. Tu cuenta y tu historial siguen guardados.</Notice>}
      {classes.data && (
        <section className="card">
          <div className="row between"><h2>En vivo hoy</h2><Link href="/agenda">Ver la agenda</Link></div>
          {classes.data.length ? <ul className="list">{classes.data.map((c) => <li key={c.id}><ClassRow item={c} onClick={() => setOpen(c.id)} /></li>)}</ul> : <p className="empty">No hay más clases hoy.</p>}
        </section>
      )}
      {videos.length > 0 && (
        <section className="stack" style={{ gap: 12 }}>
          <div className="row between"><h2>{watching.length ? 'Seguir viendo' : 'Nuevos videos'}</h2><Link href="/biblioteca">Ver la biblioteca</Link></div>
          <VideoGrid items={(watching.length ? watching : videos).slice(0, 4)} />
        </section>
      )}
      {active && companyName && <div className="card"><span className="muted">Tu plan</span><h2>{planName}</h2><p>Te lo da {companyName}.</p></div>}
      {me.plans.toSorted((a, b) => a.startsOn.localeCompare(b.startsOn)).map((p) => (
        <section key={p.id} className="card stack">
          <div className="row between"><div><h2>{p.name}</h2><small>{p.state === 'UPCOMING' ? `Empieza el ${shortDate(p.startsOn)}` : `Vence el ${shortDate(p.endsOn)}`}</small></div>{p.state === 'UPCOMING' && <Pill tone="info">Próximo</Pill>}</div>
          <ul className="list">{p.items.map((i) => <li key={i.id}><span className="grow">{i.name}</span><strong>{i.balance === null ? 'Sin límite' : `Disponibles: ${i.balance}`}</strong></li>)}</ul>
        </section>
      ))}
      {item && <ClassModal key={item.id} item={item} booking={mine.data?.find((b) => b.eventId === item.id)} onClose={() => setOpen(undefined)} onChange={() => Promise.all([classes.mutate(), mine.mutate(), refreshMe()])} />}
    </div>
  );
}
