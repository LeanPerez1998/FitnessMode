'use client';
import { addDays, type AgendaOptionsDto, type ContactDto, type EventDto, type EventKind } from '@fm/domain';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { EventForm, EventModal, EventRow, type Draft } from '@/components/agenda';
import { Calendar, Month } from '@/components/calendar';
import { Button, Chips, Icon, Notice, Select } from '@/components/ui';
import { query, useApi, useCan, useMe } from '@/lib/api';
import { EVENT_KIND, EVENT_STATUS } from '@/lib/labels';
import { clock, dayName, dayOf, monday } from '@/lib/time';

type View = 'day' | 'week' | 'month' | 'list';

export default function Agenda() {
  const { data: me } = useMe();
  const zone = me?.timeZone;
  const today = dayOf(new Date(), zone);
  const params = useSearchParams();
  const router = useRouter();
  const canEdit = useCan()('AGENDA', 'EDIT');
  const { data: options } = useApi<AgendaOptionsDto>('/admin/agenda/options');
  const contactId = params.get('contacto');
  const { data: contact } = useApi<ContactDto>(contactId ? `/admin/contacts/${contactId}` : null);
  const [view, setView] = useState<View>('week');
  const [day, setDay] = useState(today);
  const [filter, setFilter] = useState({ kind: '', hostId: '', discipline: '', status: '' });
  const [draft, setDraft] = useState<Draft>();
  const [notice, setNotice] = useState<string>();

  const month = `${day.slice(0, 7)}-01`;
  const days = view === 'day' ? [day] : Array.from({ length: 7 }, (_, i) => addDays(monday(day), i));
  const [from, to] = view === 'month' ? [monday(month), addDays(monday(month), 41)] : [days[0]!, days.at(-1)!];
  const search = query({ from, to, ...filter });
  const { data, error, mutate } = useApi<EventDto[]>(`/admin/agenda?${search}`);
  // Lo cancelado se ve solo si se lo busca.
  const events = (data ?? []).filter((e) => filter.status || e.status !== 'CANCELED');
  const open = params.get('id');
  const show = (id?: string) => router.replace(id ? `/admin/agenda?id=${id}` : '/admin/agenda', { scroll: false });
  const move = (step: number) => {
    if (view !== 'month') return setDay(addDays(day, step * days.length));
    setDay(step > 0 ? `${addDays(month, 32).slice(0, 7)}-01` : `${addDays(month, -1).slice(0, 7)}-01`);
  };
  const title = view === 'month' ? dayName(month, { month: 'long', year: 'numeric' }) : view === 'day' ? dayName(day)
    : `${dayName(days[0]!, { day: 'numeric', month: 'short' })} – ${dayName(days[6]!, { day: 'numeric', month: 'short' })}`;
  const set = (k: keyof typeof filter) => (v: string) => setFilter({ ...filter, [k]: v });
  const disciplines = [...new Set([...(options?.hosts ?? []).flatMap((h) => h.disciplines), ...(options?.services ?? []).flatMap((s) => s.discipline ?? [])])].sort();
  const list = (
    <section className="card">
      {data && !events.length && <p className="empty">No hay nada agendado en estas fechas.</p>}
      {[...new Set(events.map((e) => dayOf(e.startsAt, zone)))].map((d) => (
        <div key={d} style={{ marginBottom: 12 }}><h3 className="date">{dayName(d)}</h3>
          <ul className="list">{events.filter((e) => dayOf(e.startsAt, zone) === d).map((e) => <li key={e.id}><EventRow event={e} zone={zone} onClick={() => show(e.id)} /></li>)}</ul></div>
      ))}
    </section>
  );
  return (
    <div className="stack">
      <div className="row between">
        <h1>Agenda</h1>
        {canEdit && options && <div className="row no-print"><Button kind="secondary" onClick={() => setDraft({ day, time: '10:00', kind: 'CALL' })}>Agendar llamada</Button><Button onClick={() => setDraft({ day, time: '19:00' })}>Nueva clase</Button></div>}
      </div>
      {notice && <Notice tone="success">{notice}</Notice>}
      {error && <Notice>{error.message}</Notice>}
      <div className="row between no-print">
        <div className="row" style={{ gap: 4 }}>
          <button type="button" className="icon-btn" aria-label="Anterior" onClick={() => move(-1)}><Icon name="back" /></button>
          <button type="button" className="icon-btn" aria-label="Siguiente" style={{ transform: 'scaleX(-1)' }} onClick={() => move(1)}><Icon name="back" /></button>
          <h2 className="date">{title}</h2>{day !== today && <Button kind="text" onClick={() => setDay(today)}>Hoy</Button>}
        </div>
        <div className="wide"><Chips label="Vista" value={view} onChange={setView} options={[{ value: 'day', label: 'Día' }, { value: 'week', label: 'Semana' }, { value: 'month', label: 'Mes' }, { value: 'list', label: 'Lista' }]} /></div>
      </div>
      <div className="filters no-print">
        <Select label="Tipo" value={filter.kind} onChange={(e) => set('kind')(e.target.value)} options={[['', 'Todo'], ...(Object.keys(EVENT_KIND) as EventKind[]).map((k) => [k, `${k === 'ONE_ON_ONE' ? 'Sesiones 1:1' : `${EVENT_KIND[k]}s`}`])]} />
        <Select label="A cargo de" value={filter.hostId} onChange={(e) => set('hostId')(e.target.value)} options={[['', 'Todos'], ...(options?.hosts ?? []).map((h) => [h.id, h.name])]} />
        {disciplines.length > 0 && <Select label="Disciplina" value={filter.discipline} onChange={(e) => set('discipline')(e.target.value)} options={[['', 'Todas'], ...disciplines.map((d) => [d, d])]} />}
        <Select label="Estado" value={filter.status} onChange={(e) => set('status')(e.target.value)} options={[['', 'Sin las canceladas'], ...Object.entries(EVENT_STATUS).map(([k, v]) => [k, v.label])]} />
      </div>
      {view === 'list' ? list : (
        <>
          <div className="wide">
            {view === 'month'
              ? <Month day={day} events={events} zone={zone} today={today} onOpen={(e) => show(e.id)} onDay={(d) => { setDay(d); setView('day'); }} />
              : <Calendar days={days} events={events} zone={zone} today={today} onOpen={(e) => show(e.id)} onDay={(d) => { setDay(d); setView('day'); }}
                  onSlot={canEdit && options ? (d, time) => setDraft({ day: d, time }) : undefined}
                  onMove={canEdit && options ? (event, d, time) => { if (d !== dayOf(event.startsAt, zone) || time !== clock(event.startsAt, zone)) setDraft({ event, day: d, time }); } : undefined} />}
          </div>
          <div className="narrow">{list}</div>
        </>
      )}
      <div className="row no-print"><a className="btn secondary" href={`/api/admin/agenda/export.csv?${search}`} download>Exportar</a><Button kind="secondary" onClick={() => { setView('list'); setTimeout(() => window.print(), 100); }}>Imprimir</Button></div>
      {draft && options && <EventForm draft={draft} options={options} base="/admin/agenda" zone={zone} onClose={() => setDraft(undefined)} onDone={(text) => { setNotice(text); return mutate(); }} />}
      {!draft && contact && options && canEdit && <EventForm draft={{ day: addDays(today, 1), time: '10:00', kind: 'CALL', contact }} options={options} base="/admin/agenda" zone={zone} onClose={() => show()} onDone={(text) => { setNotice(text); return mutate(); }} />}
      {open && <EventModal key={open} id={open} base="/admin/agenda" options={options} zone={zone} canEdit={canEdit} onClose={() => show()} onChange={(text) => { if (text) setNotice(text); return mutate(); }} />}
    </div>
  );
}
