'use client';
import { CONTACT_STAGES, type AgendaOptionsDto, type ContactDto, type ContactsDto, type EventBookingDto, type EventDetailDto, type EventDto, type EventKind, type Scope } from '@fm/domain';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, query, shortDate, useApi, useMe, value } from '@/lib/api';
import { BOOKING, DIFFICULTY, EVENT_KIND, EVENT_STATUS, STAGE, WEEKDAYS } from '@/lib/labels';
import { clock, dayOf, minutesBetween, whenLabel } from '@/lib/time';
import { LiveLink } from './live-link';
import { PersonPicker } from './payment-form';
import { Button, Check, Chips, Field, Modal, Notice, Pill, ReasonModal, Select, TextArea, useSubmit } from './ui';

export const people = (e: EventDto) => (e.kind === 'CLASS' ? `${e.booked} de ${e.capacity}${e.waiting ? ` · ${e.waiting} en espera` : ''}` : e.participant?.name ?? e.contact?.name ?? '');

export function EventRow({ event: e, zone, href, onClick, hideHost }: { event: EventDto; zone?: string; href?: string; onClick?: () => void; hideHost?: boolean }) {
  const body = (
    <>
      <span className="hour">{clock(e.startsAt, zone)}</span>
      <span className="grow"><strong style={{ fontWeight: 500 }}>{e.title}</strong><small>{[EVENT_KIND[e.kind], !hideHost && e.host.name, people(e)].filter(Boolean).join(' · ')}</small></span>
      {e.replacement ? <Pill tone="error">Busca reemplazo</Pill> : e.status !== 'SCHEDULED' && <Pill tone={EVENT_STATUS[e.status].tone}>{EVENT_STATUS[e.status].label}</Pill>}
    </>
  );
  return href ? <Link className="row-btn" href={href}>{body}</Link> : <button type="button" className="row-btn" onClick={onClick}>{body}</button>;
}

const ScopeSelect = ({ event }: { event: EventDto }) => event.seriesId
  ? <Select label="Se repite cada semana. Aplicar a" name="scope" options={{ ONE: 'Solo esta fecha', FOLLOWING: 'Esta y las que siguen' }} /> : null;

// --- Crear y editar ---

export interface Draft { event?: EventDto; day: string; time: string; kind?: EventKind; contact?: ContactDto }

/** `teacher`: el profesor propone clases propias y el equipo las publica. */
export function EventForm({ draft, options, base, teacher, zone, onClose, onDone }: {
  draft: Draft; options: AgendaOptionsDto; base: string; teacher?: boolean; zone?: string; onClose: () => void; onDone: (text: string) => Promise<unknown>;
}) {
  const { event } = draft;
  const [kind, setKind] = useState<EventKind>(event?.kind ?? draft.kind ?? 'CLASS');
  const services = options.services.filter((s) => s.kind === (kind === 'CLASS' ? 'GROUP_LIVE' : 'ONE_ON_ONE'));
  const [serviceId, setServiceId] = useState(event?.service?.id ?? (services.length === 1 ? services[0]!.id : ''));
  const service = options.services.find((s) => s.id === serviceId);
  const hosts = options.hosts.filter((h) => kind === 'CALL' || (h.teacher && (!serviceId || h.serviceIds.includes(serviceId))));
  const [hostId, setHostId] = useState(event?.host.id ?? (teacher || hosts.length === 1 ? hosts[0]?.id ?? '' : ''));
  const [repeats, setRepeats] = useState(false);
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [person, setPerson] = useState<{ id: string; email: string; name: string | null }>();
  const [contact, setContact] = useState<{ id: string; name: string } | undefined>(draft.contact);
  const onConflict = useRef<'FAIL' | 'FORCE' | 'SKIP'>('FAIL');
  const disciplines = [...new Set([...(options.hosts.find((h) => h.id === hostId)?.disciplines ?? []), ...(service?.discipline ? [service.discipline] : [])])];

  const form = useSubmit(async (d) => {
    const number = (k: string) => (value(d, k) === null ? null : Number(d.get(k)));
    const details = {
      title: value(d, 'title'), description: value(d, 'description'), discipline: value(d, 'discipline'), equipment: value(d, 'equipment'), difficulty: value(d, 'difficulty') ?? 'ALL',
      hostId, day: d.get('day'), time: d.get('time'), minutes: number('minutes'), capacity: number('capacity'), onConflict: onConflict.current,
      ...(kind === 'CLASS' && { studentCameras: d.has('studentCameras'), videoSaver: d.get('videoSaver') === 'saver' }),
    };
    onConflict.current = 'FAIL';
    if (event) {
      await api(`${base}/${event.id}`, { ...details, scope: value(d, 'scope') ?? 'ONE' }, 'PUT');
      await onDone('Guardamos los cambios y avisamos a quienes corresponde.');
    } else {
      const { count } = await api<{ count: number }>(base, {
        ...details, kind, serviceId: kind === 'CALL' ? null : serviceId || null, companyId: value(d, 'companyId'), userId: kind === 'CLASS' ? null : person?.id, contactId: kind === 'CALL' ? contact?.id : null,
        weekdays: repeats ? weekdays : [], until: repeats ? value(d, 'until') : null,
      });
      const many = count > 1 ? `${count} fechas` : EVENT_KIND[kind];
      await onDone(teacher ? `Propusiste ${count > 1 ? `${count} fechas` : 'la clase'}. Cuando el equipo la confirme, los alumnos la van a ver.` : `Listo: ${many} en la agenda.`);
    }
    onClose();
  });
  const f = form.fields;
  const conflict = form.code === 'HOST_AWAY' || (form.code === 'HOST_BUSY' && repeats);
  const force = (mode: 'FORCE' | 'SKIP') => ({ type: 'submit' as const, kind: 'secondary' as const, onClick: () => { onConflict.current = mode; } });
  return (
    <Modal title={event ? `Editar ${event.title}` : teacher ? 'Proponer una clase' : 'Agendar'} onClose={onClose}>
      <form className="stack" onSubmit={form.onSubmit} noValidate key={kind}>
        {form.error && <Notice tone={conflict ? 'warning' : 'error'}>{form.error}</Notice>}
        {conflict && (
          <div className="row">
            {form.code === 'HOST_AWAY' && <Button {...force('FORCE')}>{event ? 'Guardar igual' : 'Agendar igual'}</Button>}
            {repeats && <Button {...force('SKIP')}>Saltear esos días</Button>}
          </div>
        )}
        {!event && !teacher && <Chips label="Tipo" value={kind} onChange={(k) => { setKind(k); setServiceId(''); setRepeats(false); }} options={(Object.keys(EVENT_KIND) as EventKind[]).map((k) => ({ value: k, label: EVENT_KIND[k] }))} />}
        {kind === 'ONE_ON_ONE' && !event && <Chosen label="Con" name={person?.name ?? person?.email} onClear={() => setPerson(undefined)}><PersonPicker onPick={setPerson} error={f.userId} /></Chosen>}
        {kind === 'CALL' && !event && (
          <Chosen label="Con" name={contact?.name ?? person?.name ?? person?.email} onClear={() => { setPerson(undefined); setContact(undefined); }}>
            <ContactPicker onPick={setContact} error={f.userId} /><PersonPicker onPick={setPerson} />
          </Chosen>
        )}
        <div className="grid2">
          {kind !== 'CALL' && (
            <Select label="Servicio" value={serviceId} disabled={!!event} error={f.serviceId} onChange={(e) => { setServiceId(e.target.value); form.clear('serviceId'); }}
              options={[['', 'Elegí un servicio'], ...services.map((s) => [s.id, s.name])]} />
          )}
          {!teacher && <Select label="A cargo de" value={hostId} error={f.hostId} onChange={(e) => { setHostId(e.target.value); form.clear('hostId'); }} options={[['', 'Elegí quién'], ...hosts.map((h) => [h.id, h.name])]} />}
          <Field label="Nombre (opcional)" name="title" defaultValue={event?.title ?? ''} placeholder={service?.name ?? 'Llamada'} error={f.title} />
          {kind === 'CLASS' && <><Field label="Disciplina (opcional)" name="discipline" list="disciplines" defaultValue={event?.discipline ?? service?.discipline ?? ''} key={`d${serviceId}`} error={f.discipline} /><datalist id="disciplines">{disciplines.map((d) => <option key={d}>{d}</option>)}</datalist></>}
        </div>
        <div className="grid2">
          <Field label={repeats ? 'Desde' : 'Fecha'} name="day" type="date" defaultValue={draft.day} error={f.day} />
          <Field label="Hora" name="time" type="time" defaultValue={draft.time} error={f.time} />
          <Field label="Minutos" name="minutes" type="number" inputMode="numeric" key={`m${serviceId}`} defaultValue={event ? minutesBetween(event.startsAt, event.endsAt) : service?.durationMin ?? (kind === 'CALL' ? 15 : 45)} error={f.minutes} />
          {kind === 'CLASS' && <Field label="Cupo" name="capacity" type="number" inputMode="numeric" key={`c${serviceId}`} defaultValue={event?.capacity ?? service?.capacity ?? 20} error={f.capacity} />}
        </div>
        {zone && zone !== Intl.DateTimeFormat().resolvedOptions().timeZone && <small>Hora de {zone.split('/').at(-1)!.replaceAll('_', ' ')}</small>}
        {kind === 'CLASS' && !event && (
          <>
            <Check label="Se repite cada semana" checked={repeats} onChange={(e) => setRepeats(e.target.checked)} />
            {repeats && (
              <>
                <fieldset className="week-days"><legend>Qué días</legend>
                  {WEEKDAYS.map((w, i) => <button key={w} type="button" aria-label={w} aria-pressed={weekdays.includes(i + 1)} onClick={() => setWeekdays((x) => (x.includes(i + 1) ? x.filter((y) => y !== i + 1) : [...x, i + 1]))}>{w.slice(0, 2)}</button>)}
                </fieldset>
                <Field label="Hasta" name="until" type="date" error={f.until ?? f.weekdays} hint="Hasta seis meses por vez" />
              </>
            )}
          </>
        )}
        {kind === 'CLASS' && (
          <>
            <Select label="Nivel" name="difficulty" defaultValue={event?.difficulty} options={DIFFICULTY} />
            <Field label="Qué necesita tener (opcional)" name="equipment" defaultValue={event?.equipment ?? ''} placeholder="Colchoneta, dos botellas de agua" error={f.equipment} />
            <fieldset className="stack plain" style={{ gap: 10 }}><legend>Video en vivo</legend>
              <Check label="Los alumnos pueden prender la cámara (la ve solo el profesor)" name="studentCameras" defaultChecked={event?.studentCameras ?? true} />
              <Select label="Calidad del video del profesor" name="videoSaver" defaultValue={event?.videoSaver ? 'saver' : 'high'} options={[['high', 'Alta (720p)'], ['saver', 'Ahorro de datos (360p)']]} />
              <small>Sin cámaras de alumnos y en ahorro de datos, la clase consume mucho menos. Los cambios valen para quien entra a la sala después de guardarlos.</small>
            </fieldset>
          </>
        )}
        <TextArea label={kind === 'CLASS' ? 'Descripción (opcional)' : 'Detalle (opcional)'} name="description" defaultValue={event?.description ?? ''} error={f.description} />
        {kind === 'CLASS' && !event && !teacher && options.companies.length > 0 && <Select label="Para quién" name="companyId" options={[['', 'Todos'], ...options.companies.map((c) => [c.id, `Solo ${c.name}`])]} />}
        {event && <ScopeSelect event={event} />}
        <div className="actions"><Button kind="text" onClick={onClose}>Volver</Button><Button type="submit" busy={form.busy}>{event ? 'Guardar' : teacher ? 'Proponer' : 'Agendar'}</Button></div>
      </form>
    </Modal>
  );
}

const Chosen = ({ label, name, onClear, children }: { label: string; name?: string | null; onClear: () => void; children: ReactNode }) =>
  name ? <div className="row between"><span>{label} <strong>{name}</strong></span><Button kind="text" onClick={onClear}>Cambiar</Button></div> : <>{children}</>;

function ContactPicker({ onPick, error }: { onPick: (c: ContactDto) => void; error?: string }) {
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);
  const { data } = useApi<ContactsDto>(q.length >= 2 ? `/admin/contacts?${query({ q })}` : null);
  return (
    <div>
      <Field label="Contacto" type="search" placeholder="Nombre, mail o teléfono" value={text} onChange={(e) => setText(e.target.value)} error={error} />
      {data && (
        <ul className="list" aria-label="Contactos encontrados">
          {data.items.slice(0, 5).map((c) => <li key={c.id}><span className="grow">{c.name}{c.companyName && <small>{c.companyName}</small>}</span><Button kind="secondary" aria-label={`Elegir a ${c.name}`} onClick={() => onPick(c)}>Elegir</Button></li>)}
          {!data.items.length && <li className="muted">No hay contactos con ese nombre.</li>}
        </ul>
      )}
    </div>
  );
}

// --- Ficha ---

type Mode = 'view' | 'edit' | 'cancel' | 'message' | 'add' | 'replace' | { remove: EventBookingDto };

export function EventModal({ id, base, teacher, options, zone, canEdit, onClose, onChange }: {
  id: string; base: string; teacher?: boolean; options?: AgendaOptionsDto; zone?: string; canEdit: boolean; onClose: () => void; onChange: (text?: string) => Promise<unknown>;
}) {
  const { data: e, error, mutate } = useApi<EventDetailDto>(`${base}/${id}`);
  const { data: me } = useMe();
  const [mode, setMode] = useState<Mode>('view');
  const [failed, setFailed] = useState<string>();
  const [busy, setBusy] = useState(false);
  const view = () => setMode('view');
  const refresh = (text?: string) => Promise.all([mutate(), onChange(text)]);
  const run = async (action: () => Promise<unknown>) => {
    setFailed(undefined);
    setBusy(true);
    try { await action(); await refresh(); } catch (err) { setFailed((err as Error).message); } finally { setBusy(false); }
  };
  if (!e) return <Modal title="Agenda" onClose={onClose}>{error && <Notice>{error.message}</Notice>}</Modal>;

  const now = Date.now();
  const open = e.status !== 'CANCELED' && Date.parse(e.startsAt) > now;
  const started = e.status === 'SCHEDULED' && Date.parse(e.startsAt) <= now;
  const roll = e.status === 'SCHEDULED' && Date.parse(e.startsAt) - 15 * 60_000 <= now;
  const requested = e.status === 'REQUESTED';
  const group = e.kind === 'CLASS';
  const inside = e.bookings.filter((b) => b.status === 'BOOKED');
  const waiting = e.bookings.filter((b) => b.status === 'WAITING');
  const out = e.bookings.filter((b) => b.status === 'CANCELED');

  if (mode === 'edit' && options) return <EventForm draft={{ event: e, day: dayOf(e.startsAt, zone), time: clock(e.startsAt, zone) }} options={options} base={base} zone={zone} onClose={view} onDone={refresh} />;
  if (mode === 'cancel') {
    return teacher
      ? <Modal title="Retirar la propuesta" onClose={view}><Withdraw event={e} base={base} onBack={view} onDone={async () => { await onChange('Retiraste la propuesta.'); onClose(); }} /></Modal>
      : (
        <ReasonModal title={`${requested ? 'Rechazar' : 'Cancelar'} ${e.title}`} danger confirm={requested ? 'Rechazar' : 'Cancelar clase'} onClose={view}
          intro={e.booked + e.waiting ? 'Les avisamos por mail con el motivo y les devolvemos los créditos.' : 'El motivo se le manda a quien la da.'}
          action={async (reason, d) => { await api(`${base}/${id}/cancel`, { reason, scope: value(d, 'scope') ?? 'ONE' }); await refresh(requested ? 'Rechazada. Ya avisamos.' : 'Cancelada. Ya avisamos.'); }}>
          {() => <ScopeSelect event={e} />}
        </ReasonModal>
      );
  }
  if (mode === 'replace') {
    return (
      <ReasonModal title="Pedir reemplazo" intro="Le avisamos a los profesores que pueden darla. Hasta que el equipo confirme a otra persona, la clase sigue a tu cargo." confirm="Pedir reemplazo" onClose={view}
        action={async (reason) => {
          const { notified } = await api<{ notified: number }>(`${base}/${id}/replacement`, { reason });
          await refresh(notified ? `Le avisamos a ${notified} ${notified === 1 ? 'profesor' : 'profesores'}.` : 'Quedó pedido. Ningún otro profesor da esta disciplina: lo resuelve el equipo.');
        }} />
    );
  }
  if (mode === 'message') return <Message base={`${base}/${id}`} title={e.title} onBack={view} onSent={(n) => refresh(`Mandamos el mensaje a ${n} ${n === 1 ? 'persona' : 'personas'}.`)} />;
  if (mode === 'add') {
    return (
      <Modal title={`Anotar en ${e.title}`} onClose={view}>
        <div className="stack">
          {failed && <Notice>{failed}</Notice>}
          <p>Usa el plan o los créditos de la persona. Si no hay lugar, queda en lista de espera.</p>
          <PersonPicker onPick={(p) => run(async () => { await api(`${base}/${id}/bookings`, { userId: p.id }); view(); })} />
        </div>
      </Modal>
    );
  }
  if (typeof mode === 'object') {
    return <ReasonModal title={`Sacar a ${mode.remove.user.name}`} intro="Le avisamos por mail y, si usó un crédito, lo recupera." confirm="Sacar de la clase" danger onClose={view}
      action={async (reason) => { await api(`${base}/${id}/bookings/${mode.remove.id}`, { reason }, 'DELETE'); await refresh(); }} />;
  }

  const person = (b: EventBookingDto, action?: ReactNode) => (
    <li key={b.id}><span className="grow">{teacher ? b.user.name : <Link href={`/admin/usuarios/${b.user.id}`}>{b.user.name}</Link>}{b.email && b.email !== b.user.name && <small>{b.email}</small>}</span>{action}
      {canEdit && !teacher && group && open && b.status !== 'CANCELED' && <Button kind="text" aria-label={`Sacar a ${b.user.name}`} onClick={() => setMode({ remove: b })}>Sacar</Button>}</li>
  );
  const attendance = (b: EventBookingDto) => {
    const set = (attended: boolean) => run(() => api(`${base}/${id}/bookings/${b.id}/attendance`, { attended: b.attended === attended ? null : attended }, 'PUT'));
    if (!roll || !canEdit) return b.attended !== null && <Pill tone={b.attended ? 'success' : 'error'}>{b.attended ? 'Asistió' : 'Faltó'}</Pill>;
    return <div className="chips" role="group" aria-label={`Asistencia de ${b.user.name}`}><button type="button" aria-pressed={b.attended === true} disabled={busy} onClick={() => set(true)}>Asistió</button><button type="button" aria-pressed={b.attended === false} disabled={busy} onClick={() => set(false)}>Faltó</button></div>;
  };
  const assign = (hostId: string) => run(async () => {
    await api(`${base}/${id}`, {
      title: e.title, description: e.description, discipline: e.discipline, difficulty: e.difficulty, equipment: e.equipment, capacity: e.capacity, hostId,
      day: dayOf(e.startsAt, zone), time: clock(e.startsAt, zone), minutes: minutesBetween(e.startsAt, e.endsAt), onConflict: 'FORCE',
    }, 'PUT');
  });
  return (
    <Modal title={e.title} onClose={onClose}>
      <div className="stack">
        {failed && <Notice>{failed}</Notice>}
        <div><p className="date">{whenLabel(e.startsAt, e.endsAt, zone)}</p>
          <div className="row" style={{ marginTop: 8 }}><Pill tone={EVENT_STATUS[e.status].tone}>{EVENT_STATUS[e.status].label}</Pill><Pill tone="neutral">{EVENT_KIND[e.kind]}</Pill>{e.company && <Pill tone="info">Solo {e.company.name}</Pill>}{e.seriesId && <Pill tone="neutral">Se repite</Pill>}</div></div>
        {e.status === 'SCHEDULED' && e.host.id === me?.id && <LiveLink event={e} />}
        {e.canceledReason && <Notice tone="info">Motivo: {e.canceledReason}</Notice>}
        {e.replacement && (
          <section className="stack" style={{ gap: 8 }}>
            <Notice tone="warning">{teacher ? 'Pediste reemplazo' : `${e.host.name} pidió reemplazo`}: {e.replacement.reason}</Notice>
            {!teacher && (e.replacement.offers.length
              ? <ul className="list">{e.replacement.offers.map((o) => <li key={o.id}><span className="grow">{o.name}<small>Se ofreció a darla</small></span>{canEdit && <Button kind="secondary" busy={busy} onClick={() => assign(o.id)}>Asignar</Button>}</li>)}</ul>
              : <small>Todavía no se ofreció nadie. También podés asignar a otra persona desde Editar.</small>)}
            {teacher && <div><Button kind="secondary" busy={busy} onClick={() => run(() => api(`${base}/${id}/replacement`, undefined, 'DELETE'))}>Ya no hace falta</Button></div>}
          </section>
        )}
        <dl className="facts">
          {!teacher && <div><dt>A cargo de</dt><dd>{e.host.name}</dd></div>}
          {!group && <div><dt>Con</dt><dd>{e.participant?.name ?? (e.contact && (teacher ? e.contact.name : <Link href={`/admin/contactos?id=${e.contact.id}`}>{e.contact.name}</Link>))}</dd></div>}
          {e.outcome && <div><dt>Resultado</dt><dd>{e.outcome === 'DONE' ? 'Se hizo' : 'No se presentó'}</dd></div>}
          {e.discipline && <div><dt>Disciplina</dt><dd>{e.discipline}</dd></div>}
          {group && <div><dt>Nivel</dt><dd>{DIFFICULTY[e.difficulty]}</dd></div>}
          {e.equipment && <div><dt>Necesita</dt><dd>{e.equipment}</dd></div>}
          {group && <div><dt>Video en vivo</dt><dd>{e.studentCameras ? 'Con cámaras de alumnos' : 'Sin cámaras de alumnos'} · {e.videoSaver ? 'ahorro de datos' : 'calidad alta'}</dd></div>}
        </dl>
        {e.description && <p>{e.description}</p>}
        {group && !requested && (
          <section>
            <div className="row between"><h3>Inscriptos: {e.booked} de {e.capacity}</h3>{canEdit && !teacher && open && <Button kind="text" onClick={() => setMode('add')}>Anotar a alguien</Button>}</div>
            {!inside.length && <p className="muted">Todavía no hay nadie.</p>}
            <ul className="list">{inside.map((b) => person(b, attendance(b)))}</ul>
            {waiting.length > 0 && <><h3 style={{ marginTop: 16 }}>Lista de espera: {waiting.length}</h3><ul className="list">{waiting.map((b) => person(b))}</ul></>}
            {out.length > 0 && <details style={{ marginTop: 16 }}><summary>Cancelaron: {out.length}</summary><ul className="list">{out.map((b) => person(b, <small>{b.refunded ? 'Sin costo' : 'Fuera de término'}</small>))}</ul></details>}
          </section>
        )}
        {!group && started && canEdit && !e.outcome && <Result event={e} base={`${base}/${id}`} teacher={teacher} onDone={refresh} />}
        {canEdit && (
          <div className="actions" style={{ justifyContent: 'flex-start' }}>
            {requested && open && !teacher && <Approve event={e} busy={busy} onApprove={(scope) => run(() => api(`${base}/${id}/approve`, { scope }))} />}
            {open && !teacher && <Button kind="secondary" onClick={() => setMode('edit')}>{requested && !group ? 'Proponer otro horario' : 'Editar'}</Button>}
            {!requested && e.status === 'SCHEDULED' && inside.length + waiting.length > 0 && <Button kind="secondary" onClick={() => setMode('message')}>Escribirles</Button>}
            {teacher && open && !requested && e.kind !== 'CALL' && !e.replacement && <Button kind="secondary" onClick={() => setMode('replace')}>Pedir reemplazo</Button>}
            {open && (!teacher || (requested && group)) && <Button kind="danger" onClick={() => setMode('cancel')}>{teacher ? 'Retirar' : requested ? 'Rechazar' : 'Cancelar'}</Button>}
          </div>
        )}
      </div>
    </Modal>
  );
}

const Approve = ({ event, busy, onApprove }: { event: EventDto; busy: boolean; onApprove: (s: Scope) => void }) => (
  <>
    <Button busy={busy} onClick={() => onApprove('ONE')}>{event.seriesId ? 'Confirmar esta' : 'Confirmar'}</Button>
    {event.seriesId && <Button busy={busy} onClick={() => onApprove('FOLLOWING')}>Confirmar esta y las que siguen</Button>}
  </>
);

function Withdraw({ event, base, onBack, onDone }: { event: EventDto; base: string; onBack: () => void; onDone: () => Promise<void> }) {
  const form = useSubmit(async (d) => { await api(`${base}/${event.id}`, { scope: value(d, 'scope') ?? 'ONE' }, 'DELETE'); await onDone(); });
  return (
    <form className="stack" onSubmit={form.onSubmit}>
      {form.error && <Notice>{form.error}</Notice>}
      <p>La clase del {shortDate(event.startsAt)} deja de esperar confirmación.</p>
      <ScopeSelect event={event} />
      <div className="actions"><Button kind="text" onClick={onBack}>Volver</Button><Button type="submit" kind="danger" busy={form.busy}>Retirar</Button></div>
    </form>
  );
}

function Message({ base, title, onBack, onSent }: { base: string; title: string; onBack: () => void; onSent: (n: number) => Promise<unknown> }) {
  const form = useSubmit(async (d) => { const { sent } = await api<{ sent: number }>(`${base}/message`, { message: value(d, 'message') }); await onSent(sent); onBack(); });
  return (
    <Modal title="Escribir a los inscriptos" onClose={onBack}>
      <form className="stack" onSubmit={form.onSubmit} noValidate>
        {form.error && <Notice>{form.error}</Notice>}
        <p>Les llega un mail con el asunto “{title}”. Incluye a quienes están en espera.</p>
        <TextArea label="Mensaje" name="message" error={form.fields.message} />
        <div className="actions"><Button kind="text" onClick={onBack}>Volver</Button><Button type="submit" busy={form.busy}>Enviar</Button></div>
      </form>
    </Modal>
  );
}

function Result({ event, base, teacher, onDone }: { event: EventDto; base: string; teacher?: boolean; onDone: () => Promise<unknown> }) {
  const form = useSubmit(async (d) => { await api(`${base}/result`, { outcome: d.get('outcome'), note: value(d, 'note'), stage: value(d, 'stage') }); await onDone(); });
  return (
    <form className="stack" onSubmit={form.onSubmit} noValidate>
      <h3>Cómo salió</h3>
      {form.error && <Notice>{form.error}</Notice>}
      <Select label="Resultado" name="outcome" options={{ DONE: 'Se hizo', NO_SHOW: 'No se presentó' }} />
      <TextArea label="Nota (opcional)" name="note" hint="Queda en su ficha" error={form.fields.note} />
      {event.contact && !teacher && <Select label="Pasar el contacto a" name="stage" options={[['', 'Dejarlo donde está'], ...CONTACT_STAGES.filter((s) => s !== 'CUSTOMER').map((s) => [s, STAGE[s]])]} />}
      <div><Button type="submit" busy={form.busy}>Guardar resultado</Button></div>
    </form>
  );
}

export const bookingPill = (status: keyof typeof BOOKING) => <Pill tone={BOOKING[status].tone}>{BOOKING[status].label}</Pill>;
