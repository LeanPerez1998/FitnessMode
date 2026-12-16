'use client';
import { addDays, DIFFICULTIES, type AgendaItemDto, type MyBookingDto, type SessionOptionDto } from '@fm/domain';
import { useState } from 'react';
import { ClassModal, ClassRow, RequestSession, SessionModal, StudentShell } from '@/components/student';
import { Button, Chips, Notice, Pill, Select } from '@/components/ui';
import { query, useApi, useMe } from '@/lib/api';
import { DIFFICULTY } from '@/lib/labels';
import { clock, dayName, dayOf } from '@/lib/time';

const DAYS = 14;
const MOMENTS = { '': [0, 24], morning: [0, 12], afternoon: [12, 18], night: [18, 24] } as const;

export default function StudentAgenda() {
  return <StudentShell><Agenda /></StudentShell>;
}

function Agenda() {
  const { data: me } = useMe();
  const today = dayOf(new Date());
  const [tab, setTab] = useState<'classes' | 'mine'>('classes');
  const [day, setDay] = useState(today);
  const [moment, setMoment] = useState<keyof typeof MOMENTS>('');
  const [filter, setFilter] = useState({ teacher: '', discipline: '', difficulty: '' });
  const [open, setOpen] = useState<string>();
  const [session, setSession] = useState<MyBookingDto>();
  const [asking, setAsking] = useState(false);
  const [notice, setNotice] = useState<string>();
  const instantOf = (d: string) => new Date(`${d}T00:00:00`).toISOString();
  const { data, error, mutate } = useApi<AgendaItemDto[]>(`/agenda?${query({ from: instantOf(today), to: instantOf(addDays(today, DAYS)) })}`);
  const mine = useApi<MyBookingDto[]>('/agenda/mine');
  const { data: options } = useApi<SessionOptionDto[]>('/agenda/sessions');
  const refresh = () => Promise.all([mutate(), mine.mutate()]);
  if (!me) return null;

  const unique = (xs: (string | null)[]) => [...new Set(xs.filter((x) => x !== null))].sort();
  const [teachers, disciplines] = [unique((data ?? []).map((c) => c.teacher.name)), unique((data ?? []).map((c) => c.discipline))];
  const hour = (c: AgendaItemDto) => new Date(c.startsAt).getHours();
  const [from, to] = MOMENTS[moment];
  const matches = (data ?? []).filter((c) => hour(c) >= from && hour(c) < to && (!filter.teacher || c.teacher.name === filter.teacher)
    && (!filter.discipline || c.discipline === filter.discipline) && (!filter.difficulty || c.difficulty === filter.difficulty || c.difficulty === 'ALL'));
  const list = matches.filter((c) => dayOf(c.startsAt) === day);
  const next = matches.find((c) => dayOf(c.startsAt) > day);
  const item = data?.find((c) => c.id === open);
  const set = (k: keyof typeof filter) => (e: { target: { value: string } }) => setFilter({ ...filter, [k]: e.target.value });
  return (
    <div className="stack">
      <div className="row between"><h1>Agenda</h1>{!!options?.length && <Button kind="secondary" onClick={() => setAsking(true)}>Pedir sesión 1:1</Button>}</div>
      {notice && <Notice tone="success">{notice}</Notice>}
      {error && <Notice>{error.message}</Notice>}
      <Chips label="Ver" value={tab} onChange={setTab} options={[{ value: 'classes', label: 'Clases' }, { value: 'mine', label: 'Mis reservas', count: mine.data?.length ?? 0 }]} />
      {tab === 'mine' && mine.data && (
        <section className="card">
          {!mine.data.length && <p className="empty">No tenés reservas. Elegí una clase para empezar.</p>}
          <ul className="list">
            {mine.data.map((b) => (
              <li key={b.id}>
                <button type="button" className="row-btn" onClick={() => { if (b.kind === 'CLASS' && data?.some((c) => c.id === b.eventId)) setOpen(b.eventId); else setSession(b); }}>
                  <span className="grow"><strong style={{ fontWeight: 600 }}>{b.title}</strong><small className="date">{dayName(dayOf(b.startsAt), { weekday: 'long', day: 'numeric', month: 'short' })}, {clock(b.startsAt)} · {b.teacher}</small></span>
                  {b.status === 'BOOKED' ? <Pill tone="success">Reservada</Pill> : b.status === 'REQUESTED' ? <Pill tone="warning">Por confirmar</Pill> : <Pill tone="warning">En espera: {b.position}</Pill>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {tab === 'classes' && <><div className="days" role="group" aria-label="Día">
        {Array.from({ length: DAYS }, (_, i) => addDays(today, i)).map((d) => (
          <button key={d} type="button" aria-pressed={d === day} aria-label={dayName(d)} onClick={() => setDay(d)}>{d === today ? 'Hoy' : dayName(d, { weekday: 'short' })}<strong>{Number(d.slice(8))}</strong></button>
        ))}
      </div>
      <Chips label="Momento del día" value={moment} onChange={setMoment} options={[{ value: '', label: 'Todo el día' }, { value: 'morning', label: 'Mañana' }, { value: 'afternoon', label: 'Tarde' }, { value: 'night', label: 'Noche' }]} />
      {(teachers.length > 1 || disciplines.length > 1) && (
        <details open={Object.values(filter).some(Boolean) || undefined}><summary>Filtrar por disciplina, profesor o nivel</summary><div className="filters" style={{ marginTop: 12 }}>
          {disciplines.length > 1 && <Select label="Disciplina" value={filter.discipline} onChange={set('discipline')} options={[['', 'Todas'], ...disciplines.map((d) => [d, d])]} />}
          {teachers.length > 1 && <Select label="Profesor" value={filter.teacher} onChange={set('teacher')} options={[['', 'Todos'], ...teachers.map((t) => [t, t])]} />}
          <Select label="Nivel" value={filter.difficulty} onChange={set('difficulty')} options={[['', 'Todos'], ...DIFFICULTIES.filter((d) => d !== 'ALL').map((d) => [d, DIFFICULTY[d]])]} />
        </div></details>
      )}
      {data && (
        <section className="card">
          <h2 className="date">{day === today ? 'Hoy' : dayName(day)}</h2>
          {list.length ? <ul className="list">{list.map((c) => <li key={c.id}><ClassRow item={c} onClick={() => setOpen(c.id)} /></li>)}</ul>
            : <div className="empty stack" style={{ alignItems: 'center' }}><span>No hay clases {day === today ? 'para lo que queda de hoy' : 'ese día'}.</span>{next && <Button kind="secondary" onClick={() => setDay(dayOf(next.startsAt))}>Ir a la próxima</Button>}</div>}
        </section>
      )}</>}
      {item && <ClassModal key={item.id} item={item} booking={mine.data?.find((b) => b.eventId === item.id)} onClose={() => setOpen(undefined)} onChange={refresh} />}
      {session && <SessionModal booking={session} onClose={() => setSession(undefined)} onChange={refresh} />}
      {asking && options && <RequestSession options={options} onClose={() => setAsking(false)} onDone={(text) => { setNotice(text); return refresh(); }} />}
    </div>
  );
}
