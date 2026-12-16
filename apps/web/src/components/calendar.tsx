'use client';
import { addDays, type EventDto, type EventKind } from '@fm/domain';
import type { DragEvent, MouseEvent } from 'react';
import type { Tone } from '@/lib/labels';
import { WEEKDAYS } from '@/lib/labels';
import { clock, dayName, dayOf, monday } from '@/lib/time';

const HOUR = 68;
const TONE: Record<EventKind, Tone> = { CLASS: 'info', ONE_ON_ONE: 'success', CALL: 'neutral' };
const minuteOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const timeOf = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
const look = (e: EventDto) => `ev ${e.replacement ? 'error notice' : TONE[e.kind]} ${e.status.toLowerCase()}`;

/** Reparte en columnas las que se dan a la misma hora. */
function lanes(events: EventDto[]) {
  const out: { e: EventDto; lane: number; of: number }[] = [];
  let group: typeof out = [];
  let end = '';
  for (const e of [...events].sort((a, b) => a.startsAt.localeCompare(b.startsAt))) {
    if (e.startsAt >= end) { group = []; end = ''; }
    const used = group.filter((g) => g.e.endsAt > e.startsAt).map((g) => g.lane);
    let lane = 0;
    while (used.includes(lane)) lane++;
    const item = { e, lane, of: 1 };
    group.push(item);
    out.push(item);
    if (e.endsAt > end) end = e.endsAt;
    const of = Math.max(...group.map((g) => g.lane)) + 1;
    for (const g of group) g.of = of;
  }
  return out;
}

/** Semana o día. Se arrastra una clase para moverla y se toca un hueco para agendar. */
export function Calendar({ days, events, zone, today, onOpen, onDay, onSlot, onMove }: {
  days: string[]; events: EventDto[]; zone?: string; today: string; onOpen: (e: EventDto) => void; onDay: (day: string) => void;
  onSlot?: (day: string, time: string) => void; onMove?: (e: EventDto, day: string, time: string) => void;
}) {
  const at = (iso: string) => minuteOf(clock(iso, zone));
  const length = (e: EventDto) => (Date.parse(e.endsAt) - Date.parse(e.startsAt)) / 60_000;
  const first = Math.min(7, ...events.map((e) => Math.floor(at(e.startsAt) / 60)));
  const last = Math.max(22, ...events.map((e) => Math.min(24, Math.ceil((at(e.startsAt) + length(e)) / 60))));
  const minuteAt = (e: MouseEvent | DragEvent, step: number, offset = 0) => {
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top - offset;
    return Math.min(last * 60 - step, Math.max(first * 60, first * 60 + Math.round((y / HOUR) * 60 / step) * step));
  };
  const drop = (day: string) => (ev: DragEvent) => {
    ev.preventDefault();
    const [id, offset] = ev.dataTransfer.getData('text/plain').split('|');
    const e = events.find((x) => x.id === id);
    if (e) onMove!(e, day, timeOf(minuteAt(ev, 15, Number(offset))));
  };
  return (
    <section className="card cal" style={{ '--days': days.length, '--hours': last - first } as React.CSSProperties}>
      <header><span />{days.map((d) => <button key={d} type="button" className="date" aria-current={d === today ? 'date' : undefined} onClick={() => onDay(d)}>{dayName(d, { weekday: 'short', day: 'numeric' })}</button>)}</header>
      <div className="hours" aria-hidden="true">{Array.from({ length: last - first - 1 }, (_, i) => <span key={i} style={{ top: (i + 1) * HOUR }}>{first + i + 1}:00</span>)}</div>
      {days.map((d) => (
        <div key={d} className={`col ${onSlot ? 'can' : ''}`} role="group" aria-label={dayName(d)} onDragOver={onMove && ((e) => e.preventDefault())} onDrop={onMove && drop(d)}
          onClick={onSlot && ((e) => { if (e.target === e.currentTarget) onSlot(d, timeOf(minuteAt(e, 30, HOUR / 4))); })}>
          {lanes(events.filter((e) => dayOf(e.startsAt, zone) === d)).map(({ e, lane, of }) => (
            <button key={e.id} type="button" className={look(e)} onClick={() => onOpen(e)}
              draggable={!!onMove && e.status !== 'CANCELED' && Date.parse(e.startsAt) > Date.now()}
              onDragStart={(ev) => ev.dataTransfer.setData('text/plain', `${e.id}|${ev.clientY - ev.currentTarget.getBoundingClientRect().top}`)}
              style={{ top: ((at(e.startsAt) - first * 60) / 60) * HOUR + 1, height: Math.max(26, (length(e) / 60) * HOUR - 2), left: `calc(${(lane / of) * 100}% + 2px)`, width: `calc(${100 / of}% - 4px)` }}>
              <strong>{clock(e.startsAt, zone)} {e.title}</strong>{e.participant?.name ?? e.contact?.name ?? `${e.host.name} · ${e.booked}/${e.capacity}`}
            </button>
          ))}
        </div>
      ))}
    </section>
  );
}

export function Month({ day, events, zone, today, onOpen, onDay }: { day: string; events: EventDto[]; zone?: string; today: string; onOpen: (e: EventDto) => void; onDay: (day: string) => void }) {
  const start = monday(`${day.slice(0, 7)}-01`);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i)).filter((d, i, all) => i < 35 || all[35]!.slice(0, 7) === day.slice(0, 7));
  return (
    <section className="card month">
      {WEEKDAYS.map((w) => <div key={w} className="head">{w.slice(0, 3)}</div>)}
      {cells.map((d) => {
        const list = events.filter((e) => dayOf(e.startsAt, zone) === d);
        return (
          <div key={d} className={d.slice(0, 7) === day.slice(0, 7) ? '' : 'out'}>
            <button type="button" className="num" aria-label={dayName(d)} aria-current={d === today ? 'date' : undefined} style={d === today ? { color: 'var(--info)' } : undefined} onClick={() => onDay(d)}>{Number(d.slice(8))}</button>
            {list.slice(0, 3).map((e) => <button key={e.id} type="button" className={look(e)} onClick={() => onOpen(e)}>{clock(e.startsAt, zone)} {e.title}</button>)}
            {list.length > 3 && <button type="button" className="ev neutral" onClick={() => onDay(d)}>{list.length - 3} más</button>}
          </div>
        );
      })}
    </section>
  );
}
