'use client';
import type { AgendaItemDto, MyBookingDto, SessionOptionDto } from '@fm/domain';
import { useState, type ReactNode } from 'react';
import { api, query, useApi } from '@/lib/api';
import { DIFFICULTY } from '@/lib/labels';
import { clock, dayName, dayOf, whenLabel } from '@/lib/time';
import { LiveLink } from './live-link';
import { Shell } from './shell';
import { Button, Modal, Notice, Pill, Select } from './ui';

export const StudentShell = ({ children }: { children: ReactNode }) => (
  <Shell allow={() => true} nav={(me) => (me.roles.includes('STUDENT') ? [
    { href: '/inicio', label: 'Inicio', icon: 'home', show: true },
    { href: '/agenda', label: 'Agenda', icon: 'calendar', show: true },
    { href: '/biblioteca', label: 'Videos', icon: 'video', show: me.videos },
    { href: '/profesor/agenda', label: 'Dar clases', icon: 'teacher', show: me.roles.includes('TEACHER') },
  ] : [])}>{children}</Shell>
);

export const classPill = (c: AgendaItemDto) =>
  c.mine === 'BOOKED' ? <Pill tone="success">Reservada</Pill> : c.mine === 'WAITING' ? <Pill tone="warning">En espera</Pill>
    : c.free === 0 ? <Pill tone="neutral">Completa</Pill> : <Pill tone={c.free <= 3 ? 'warning' : 'info'}>{c.free} {c.free === 1 ? 'lugar' : 'lugares'}</Pill>;

export const ClassRow = ({ item: c, onClick }: { item: AgendaItemDto; onClick: () => void }) => (
  <button type="button" className="row-btn" onClick={onClick}>
    <span className="hour">{clock(c.startsAt)}</span>
    <span className="grow"><strong style={{ fontWeight: 600 }}>{c.title}</strong><small>{[c.teacher.name, c.discipline, `${Math.round((Date.parse(c.endsAt) - Date.parse(c.startsAt)) / 60_000)} min`, c.difficulty !== 'ALL' && DIFFICULTY[c.difficulty]].filter(Boolean).join(' · ')}</small></span>
    {classPill(c)}
  </button>
);

const calendarLink = (b: MyBookingDto) => <a className="btn secondary" href={`/api/agenda/bookings/${b.id}/calendar.ics`} download="clase.ics">Agregar al calendario</a>;

/** Ficha de la clase: se reserva, se entra a la lista de espera o se cancela con un toque. */
export function ClassModal({ item: c, booking, onClose, onChange }: { item: AgendaItemDto; booking?: MyBookingDto; onClose: () => void; onChange: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [done, setDone] = useState<string>();
  const [asking, setAsking] = useState(false);
  const run = async (action: () => Promise<string>) => {
    setBusy(true);
    setError(undefined);
    try { setDone(await action()); setAsking(false); } catch (e) { setError((e as Error).message); } finally { await onChange(); setBusy(false); }
  };
  const book = () => run(async () => (await api<{ status: string }>(`/agenda/${c.id}`, {})).status === 'BOOKED' ? 'Reservada. ¡Te esperamos!' : 'Estás en la lista de espera. Si se libera un lugar, te avisamos por mail.');
  const cancel = () => run(async () => (await api<{ refunded: boolean }>(`/agenda/${c.id}`, undefined, 'DELETE')).refunded ? 'Cancelaste tu reserva.' : 'Cancelaste tu reserva. El crédito no se devuelve.');
  const late = Date.now() > Date.parse(c.freeUntil);
  const { reason, left } = c.cover;
  return (
    <Modal title={c.title} onClose={onClose}>
      <div className="stack">
        {error && <Notice>{error}</Notice>}
        {done && <Notice tone="success">{done}</Notice>}
        <div><p className="date">{whenLabel(c.startsAt, c.endsAt)}</p><div className="row" style={{ marginTop: 8 }}>{classPill(c)}{c.forCompany && <Pill tone="info">Solo para tu empresa</Pill>}</div></div>
        {c.description && <p>{c.description}</p>}
        <dl className="facts">
          <div><dt>Profesor</dt><dd>{c.teacher.name}</dd></div>
          <div><dt>Nivel</dt><dd>{DIFFICULTY[c.difficulty]}</dd></div>
          {c.equipment && <div><dt>Qué necesitás</dt><dd>{c.equipment}</dd></div>}
        </dl>
        {c.teacher.bio && <p className="muted">{c.teacher.bio}</p>}

        {!c.mine && (reason === 'OK' ? (
          <>
            <p>{left === null ? 'Incluida en tu plan, sin límite.' : `Usa 1 crédito de ${c.serviceName}. Te ${left === 1 ? 'queda 1' : `quedan ${left}`}.`} {c.free === 0
              ? `Está completa${c.waiting ? ` y hay ${c.waiting} en espera` : ''}. No usás el crédito hasta tener lugar.`
              : late ? 'Falta poco para que empiece: si la cancelás, no recuperás el crédito.' : `Podés cancelar sin costo hasta el ${dayName(dayOf(c.freeUntil), { weekday: 'long', day: 'numeric' })} a las ${clock(c.freeUntil)}.`}</p>
            <Button busy={busy} onClick={book}>{c.free ? 'Confirmar reserva' : 'Entrar a la lista de espera'}</Button>
          </>
        ) : <Notice tone="info">{reason === 'NO_CREDITS' ? `No te quedan créditos de ${c.serviceName}.` : 'Tu plan no incluye esta clase para ese día.'} Escribinos para sumar créditos o cambiar de plan.</Notice>)}
        {c.mine === 'WAITING' && (
          <>
            {booking?.position && <p>Tu lugar en la espera: {booking.position}.</p>}
            {c.free > 0 && <Button busy={busy} onClick={() => run(async () => { await api(`/agenda/${c.id}/claim`, {}); return 'Reservada. ¡Te esperamos!'; })}>Hay un lugar: reservarlo</Button>}
            <Button kind="secondary" busy={busy} onClick={cancel}>Salir de la lista de espera</Button>
          </>
        )}
        {c.mine === 'BOOKED' && <LiveLink event={{ ...c, kind: 'CLASS' }} />}
        {c.mine === 'BOOKED' && booking && (asking ? (
          <>
            <Notice tone={booking.refundable || !booking.usesCredit ? 'info' : 'warning'}>{!booking.usesCredit ? 'Le damos tu lugar a otra persona.' : booking.refundable ? 'Recuperás el crédito.' : 'Ya pasó el límite para cancelar sin costo: no recuperás el crédito.'}</Notice>
            <div className="actions"><Button kind="text" onClick={() => setAsking(false)}>Volver</Button><Button kind="danger" busy={busy} onClick={cancel}>Cancelar mi reserva</Button></div>
          </>
        ) : <div className="row">{calendarLink(booking)}<Button kind="danger" onClick={() => { setDone(undefined); setAsking(true); }}>Cancelar reserva</Button></div>)}
      </div>
    </Modal>
  );
}

/** Sesión 1:1, o una clase más allá de las dos semanas que muestra la agenda. */
export function SessionModal({ booking: b, onClose, onChange }: { booking: MyBookingDto; onClose: () => void; onChange: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const cancel = async () => {
    setBusy(true);
    try { await api(`/agenda/${b.eventId}`, undefined, 'DELETE'); await onChange(); onClose(); } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  return (
    <Modal title={b.title} onClose={onClose}>
      <div className="stack">
        {error && <Notice>{error}</Notice>}
        <p className="date">{whenLabel(b.startsAt, b.endsAt)}, con {b.teacher}</p>
        {b.status === 'BOOKED' && <LiveLink event={{ ...b, id: b.eventId }} />}
        {b.status === 'REQUESTED' && <Notice tone="info">Falta que la confirmemos. Te avisamos por mail.</Notice>}
        {b.status !== 'WAITING' && b.usesCredit && !b.refundable && <Notice tone="warning">Ya pasó el límite para cancelar sin costo: si la cancelás, no recuperás el crédito.</Notice>}
        <div className="row">{b.status === 'BOOKED' && calendarLink(b)}<Button kind="danger" busy={busy} onClick={cancel}>{b.status === 'REQUESTED' ? 'Cancelar el pedido' : b.status === 'WAITING' ? 'Salir de la lista de espera' : 'Cancelar reserva'}</Button></div>
      </div>
    </Modal>
  );
}

export function RequestSession({ options, onClose, onDone }: { options: SessionOptionDto[]; onClose: () => void; onDone: (text: string) => Promise<unknown> }) {
  const [serviceId, setServiceId] = useState(options[0]!.serviceId);
  const service = options.find((o) => o.serviceId === serviceId)!;
  const [teacherId, setTeacherId] = useState(service.teachers[0]!.id);
  const teacher = service.teachers.find((t) => t.id === teacherId) ?? service.teachers[0]!;
  const { data: slots, error, mutate } = useApi<string[]>(`/agenda/sessions/slots?${query({ serviceId, teacherId: teacher.id })}`);
  const [slot, setSlot] = useState<string>();
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  const ask = async () => {
    setState({ busy: true });
    try {
      const { confirmed } = await api<{ confirmed: boolean }>('/agenda/sessions', { serviceId, teacherId: teacher.id, startsAt: slot });
      await onDone(confirmed ? 'Tu sesión quedó confirmada.' : 'Recibimos tu pedido. Te avisamos por mail cuando la confirmemos.');
      onClose();
    } catch (e) {
      setState({ error: (e as Error).message });
      setSlot(undefined);
      await mutate();
    }
  };
  const days = [...new Set((slots ?? []).map((s) => dayOf(s)))];
  return (
    <Modal title="Pedir una sesión 1:1" onClose={onClose}>
      <div className="stack">
        {(state.error ?? error) && <Notice>{state.error ?? error!.message}</Notice>}
        <div className="grid2">
          <Select label="Sesión" value={serviceId} onChange={(e) => { setServiceId(e.target.value); setSlot(undefined); }} options={options.map((o) => [o.serviceId, `${o.name} · ${o.minutes} min`])} />
          <Select label="Con" value={teacher.id} onChange={(e) => { setTeacherId(e.target.value); setSlot(undefined); }} options={service.teachers.map((t) => [t.id, t.name])} />
        </div>
        {teacher.bio && <p className="muted">{teacher.bio}</p>}
        {slots && !slots.length && <Notice tone="info">No hay horarios que puedas pedir en las próximas dos semanas: tu plan no incluye esta sesión, no te quedan créditos o no hay lugar.</Notice>}
        {days.map((d) => (
          <section key={d} className="stack" style={{ gap: 8 }}><h3 className="date">{dayName(d)}</h3>
            <div className="slots">{slots!.filter((s) => dayOf(s) === d).map((s) => <button key={s} type="button" aria-pressed={s === slot} onClick={() => setSlot(s)}>{clock(s)}</button>)}</div></section>
        ))}
        <div className="actions"><Button kind="text" onClick={onClose}>Volver</Button><Button busy={state.busy} disabled={!slot} onClick={ask}>{slot ? `Pedir para las ${clock(slot)}` : 'Elegí un horario'}</Button></div>
      </div>
    </Modal>
  );
}
