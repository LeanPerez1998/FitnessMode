'use client';
import { addDays, type EventDto, type TeacherDto } from '@fm/domain';
import Link from 'next/link';
import { useState } from 'react';
import { EventForm, EventModal, EventRow } from '@/components/agenda';
import { LiveLink } from '@/components/live-link';
import { Button, Icon, Notice, Pill } from '@/components/ui';
import { api, query, useApi, useMe } from '@/lib/api';
import { clock, dayName, dayOf, monday } from '@/lib/time';

export default function TeacherAgenda() {
  const { data: me } = useMe();
  const zone = me?.timeZone;
  const today = dayOf(new Date(), zone);
  const [week, setWeek] = useState(monday(today));
  const { data, error, mutate } = useApi<EventDto[]>(`/teacher/agenda?${query({ from: week, to: addDays(week, 6) })}`);
  const { data: profile } = useApi<TeacherDto>('/teacher/profile');
  const replacements = useApi<EventDto[]>('/teacher/replacements');
  const [open, setOpen] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string }>();
  const events = (data ?? []).filter((e) => e.status !== 'CANCELED');
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i)).filter((d) => d === today || events.some((e) => dayOf(e.startsAt, zone) === d));
  const offer = async (e: EventDto) => {
    try {
      await api(`/teacher/replacements/${e.id}`, {});
      setNotice({ ok: true, text: 'Listo. El equipo va a confirmar quién la da y te avisamos por mail.' });
    } catch (err) {
      setNotice({ ok: false, text: (err as Error).message });
    }
    await replacements.mutate();
  };
  const refresh = (text?: string) => { if (text) setNotice({ ok: true, text }); return mutate(); };
  const classes = events.filter((e) => e.kind === 'CLASS' && e.status === 'SCHEDULED');
  const enrolled = classes.reduce((n, e) => n + e.booked, 0);
  return (
    <div className="stack">
      <div className="row between"><h1>Mi agenda</h1>{profile && profile.services.some((s) => s.kind === 'GROUP_LIVE') && <Button onClick={() => setAdding(true)}>Proponer una clase</Button>}</div>
      {error && <Notice>{error.message}</Notice>}
      {notice && <Notice tone={notice.ok ? 'success' : 'error'}>{notice.text}</Notice>}
      {profile && !profile.availability.length && <Notice tone="info">Todavía no cargaste cuándo podés dar clases. <Link href="/profesor/horarios">Cargar mis horarios</Link></Notice>}
      {!!replacements.data?.length && (
        <section className="card">
          <h2>Buscan reemplazo</h2>
          <ul className="list">
            {replacements.data.map((e) => (
              <li key={e.id}><span className="grow"><strong style={{ fontWeight: 500 }}>{e.title}</strong><small className="date">{dayName(dayOf(e.startsAt, zone))}, {clock(e.startsAt, zone)} · la da {e.host.name}</small></span>
                {e.replacement?.offers.some((o) => o.id === me?.id) ? <Pill tone="success">Te ofreciste</Pill> : <Button kind="secondary" onClick={() => offer(e)}>Puedo darla</Button>}</li>
            ))}
          </ul>
        </section>
      )}
      <div className="row" style={{ gap: 4 }}>
        <button type="button" className="icon-btn" aria-label="Semana anterior" onClick={() => setWeek(addDays(week, -7))}><Icon name="back" /></button>
        <button type="button" className="icon-btn" aria-label="Semana siguiente" style={{ transform: 'scaleX(-1)' }} onClick={() => setWeek(addDays(week, 7))}><Icon name="back" /></button>
        <h2>{dayName(week, { day: 'numeric', month: 'short' })} – {dayName(addDays(week, 6), { day: 'numeric', month: 'short' })}</h2>
      </div>
      {data && <p className="muted">{classes.length} {classes.length === 1 ? 'clase' : 'clases'} · {enrolled} {enrolled === 1 ? 'inscripto' : 'inscriptos'}</p>}
      {data && days.map((d) => {
        const list = events.filter((e) => dayOf(e.startsAt, zone) === d);
        return (
          <section key={d} className="card"><h3 className="date">{d === today ? 'Hoy' : dayName(d)}</h3>
            {list.length ? <ul className="list">{list.map((e) => <li key={e.id}><EventRow event={e} zone={zone} hideHost onClick={() => setOpen(e.id)} />{e.status === 'SCHEDULED' && <LiveLink event={e} />}</li>)}</ul> : <p className="muted">No tenés nada hoy.</p>}</section>
        );
      })}
      {data && !days.length && <p className="card empty">No tenés nada agendado esta semana.</p>}
      {adding && profile && (
        <EventForm draft={{ day: addDays(today, 1), time: '19:00' }} teacher zone={zone} base="/teacher/agenda" onClose={() => setAdding(false)} onDone={refresh}
          options={{ services: profile.services, companies: [], hosts: [{ id: profile.id, name: profile.name ?? '', teacher: true, serviceIds: profile.services.map((s) => s.id), disciplines: profile.disciplines }] }} />
      )}
      {open && <EventModal key={open} id={open} base="/teacher/agenda" teacher canEdit zone={zone} onClose={() => setOpen(undefined)} onChange={refresh} />}
    </div>
  );
}
