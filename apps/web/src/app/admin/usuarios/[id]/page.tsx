'use client';
import type { PackageDto, PaymentsPageDto, PlanDto, UserDetailDto } from '@fm/domain';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { use, useState } from 'react';
import { Notes } from '@/components/notes';
import { CurrentPlan, PaymentForm } from '@/components/payment-form';
import { Button, Chips, Field, Icon, Modal, Notice, Pill, ReasonModal, Select, useSubmit } from '@/components/ui';
import { api, dateTime, money, shortDate, today, useApi, useCan, value } from '@/lib/api';
import { BOOKING, METHOD, PLAN_STATE, SITUATION, USER_STATUS } from '@/lib/labels';

type Open = 'pay' | 'courtesy' | 'edit' | 'ENABLE' | 'SUSPEND' | 'DISABLE' | { credits: PlanDto['items'][number] } | { extend: PlanDto } | { cancel: PlanDto };
const STATUS = {
  ENABLE: { title: 'Habilitar la cuenta', confirm: 'Habilitar', intro: 'Va a poder volver a entrar. Si nunca activó su cuenta, le mandamos una invitación nueva.' },
  SUSPEND: { title: 'Suspender la cuenta', confirm: 'Suspender', intro: 'Se le corta el acceso ahora mismo y se cancelan sus reservas. Conserva su plan y su historial.' },
  DISABLE: { title: 'Dar de baja', confirm: 'Dar de baja', intro: 'Se le corta el acceso, se cancelan sus reservas y se anulan sus invitaciones. La podés volver a habilitar.' },
};

export default function User({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const can = useCan();
  const { data: u, error, mutate } = useApi<UserDetailDto>(`/admin/users/${id}`);
  const payments = useApi<PaymentsPageDto>(can('PAYMENTS', 'VIEW') ? `/admin/payments?userId=${id}` : null);
  const invited = useSearchParams().get('invitado');
  const [tab, setTab] = useState<'plan' | 'bookings' | 'payments' | 'notes'>('plan');
  const [open, setOpen] = useState<Open>();
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | undefined>(invited === null ? undefined
    : invited === '1' ? { ok: true, text: 'Le mandamos la invitación.' } : { ok: false, text: 'La cuenta quedó creada, pero el mail no salió. Reenviá la invitación.' });
  const close = () => setOpen(undefined);
  const refresh = () => Promise.all([mutate(), payments.mutate()]);
  const post = async (path: string, body: object) => { await api(`/admin/users/${id}${path}`, body); await refresh(); };

  if (error && !u) return <Notice>{error.message}</Notice>;
  if (!u) return null;
  const canEdit = can('USERS', 'EDIT') && !u.staff;
  const approve = can('USERS', 'APPROVE');
  const off = u.status === 'SUSPENDED' || u.status === 'DISABLED';
  const resend = async () => {
    try {
      const { emailSent } = await api<{ emailSent: boolean }>(`/admin/users/${id}/resend`, {});
      setNotice(emailSent ? { ok: true, text: 'Reenviamos la invitación.' } : { ok: false, text: 'El mail no salió. Probá de nuevo.' });
    } catch (e) {
      setNotice({ ok: false, text: (e as Error).message });
    }
  };
  const live = u.plans.filter((p) => p.state === 'ACTIVE' || p.state === 'UPCOMING').sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  const past = u.plans.filter((p) => p.state === 'EXPIRED' || p.state === 'CANCELED');
  return (
    <div className="stack">
      <Link href="/admin/usuarios" className="row" style={{ gap: 4, minHeight: 48, alignSelf: 'flex-start' }}><Icon name="back" />Usuarios</Link>
      <div className="row between">
        <div><div className="row"><h1>{u.name ?? u.email}</h1><Pill tone={SITUATION[u.situation].tone}>{SITUATION[u.situation].label}</Pill></div>{u.name && <p className="muted">{u.email}</p>}</div>
        {can('PAYMENTS', 'EDIT') && !off && <Button onClick={() => setOpen('pay')}>Registrar pago</Button>}
      </div>
      {notice && <Notice tone={notice.ok ? 'success' : 'error'}>{notice.text}</Notice>}
      {u.staff && <Notice tone="info">Es parte del equipo: su acceso al portal se maneja desde Equipo.</Notice>}
      <section className="card stack">
        <dl className="facts">
          <div><dt>Cuenta</dt><dd>{USER_STATUS[u.status]}</dd></div>
          <div><dt>Teléfono</dt><dd>{u.phone ?? 'Sin cargar'}</dd></div>
          <div><dt>Alta</dt><dd>{shortDate(u.createdAt)}</dd></div>
          <div><dt>Último ingreso</dt><dd>{u.lastSignInAt ? dateTime(u.lastSignInAt) : 'Nunca entró'}</dd></div>
        </dl>
        {canEdit && (
          <div className="row">
            <Button kind="secondary" onClick={() => setOpen('edit')}>Editar datos</Button>
            {u.status === 'INVITED' && <Button kind="secondary" onClick={resend}>Reenviar invitación</Button>}
            {off && <Button kind="secondary" onClick={() => setOpen('ENABLE')}>Habilitar</Button>}
            {u.status === 'ENABLED' && <Button kind="secondary" onClick={() => setOpen('SUSPEND')}>Suspender</Button>}
            {u.status !== 'DISABLED' && <Button kind="danger" onClick={() => setOpen('DISABLE')}>Dar de baja</Button>}
          </div>
        )}
      </section>
      <Chips label="Sección" value={tab} onChange={setTab} options={[
        { value: 'plan', label: 'Plan y créditos' }, { value: 'bookings', label: 'Clases', count: u.bookings.length }, ...(can('PAYMENTS', 'VIEW') ? [{ value: 'payments' as const, label: 'Pagos', count: payments.data?.total }] : []), { value: 'notes', label: 'Notas', count: u.notes.length },
      ]} />

      {tab === 'plan' && (
        <>
          {u.company && (
            <section className="card row between">
              <div><span className="muted">Plan de empresa · {u.company.name}</span><h2>{u.company.planName}</h2></div>
              <Pill tone={u.company.contractInForce ? 'success' : 'error'}>{u.company.contractInForce ? 'Vigente' : 'Contrato no vigente'}</Pill>
            </section>
          )}
          {live.map((p) => (
            <section key={p.id} className="card stack">
              <div className="row between">
                <div><h2>{p.name}</h2><small>{shortDate(p.startsOn)} – {shortDate(p.endsOn)}{p.source === 'COURTESY' && ' · cortesía'}{!p.base && ' · se suma al plan'}</small></div>
                <Pill tone={PLAN_STATE[p.state].tone}>{PLAN_STATE[p.state].label}</Pill>
              </div>
              <ul className="list">
                {p.items.map((i) => (
                  <li key={i.id}><span className="grow">{i.name}</span><strong>{i.balance === null ? 'Sin límite' : `Disponibles: ${i.balance}`}</strong>
                    {approve && !off && i.balance !== null && p.state === 'ACTIVE' && <Button kind="text" aria-label={`Ajustar créditos de ${i.name}`} onClick={() => setOpen({ credits: i })}>Ajustar</Button>}</li>
                ))}
              </ul>
              {approve && <div className="row"><Button kind="secondary" onClick={() => setOpen({ extend: p })}>Extender</Button><Button kind="danger" onClick={() => setOpen({ cancel: p })}>Cancelar plan</Button></div>}
            </section>
          ))}
          {!live.length && !u.company && <p className="card empty">No tiene un plan vigente.</p>}
          {approve && !off && <div><Button kind="secondary" onClick={() => setOpen('courtesy')}>Dar una cortesía</Button></div>}
          {past.length > 0 && (
            <section className="card"><h2>Planes anteriores</h2><ul className="list">
              {past.map((p) => <li key={p.id}><span className="grow">{p.name}<small>{shortDate(p.startsOn)} – {shortDate(p.endsOn)}</small></span><Pill tone={PLAN_STATE[p.state].tone}>{PLAN_STATE[p.state].label}</Pill></li>)}
            </ul></section>
          )}
          {u.credits.length > 0 && (
            <section className="card"><h2>Movimientos de créditos</h2><ul className="list">
              {u.credits.map((c, i) => <li key={i}><span className="grow">{c.reason}<small>{c.service} · {dateTime(c.at)}</small></span><strong>{c.delta > 0 ? `+${c.delta}` : c.delta}</strong></li>)}
            </ul></section>
          )}
        </>
      )}
      {tab === 'bookings' && (
        <section className="card">
          {!u.bookings.length && <p className="empty">Todavía no reservó ninguna clase.</p>}
          <ul className="list">{u.bookings.map((b) => (
            <li key={b.id}><span className="grow">{b.title}<small>{dateTime(b.startsAt)}</small></span>
              {b.attended !== null && b.status === 'BOOKED' ? <Pill tone={b.attended ? 'success' : 'error'}>{b.attended ? 'Asistió' : 'Faltó'}</Pill> : <Pill tone={BOOKING[b.status].tone}>{BOOKING[b.status].label}</Pill>}</li>
          ))}</ul>
        </section>
      )}
      {tab === 'payments' && (
        <section className="card">
          {payments.data?.items.length === 0 && <p className="empty">Todavía no tiene pagos.</p>}
          <ul className="list">
            {payments.data?.items.map((p) => <li key={p.id}><span className="grow">{p.packageName}<small>{shortDate(p.paidOn)} · {METHOD[p.method]}{p.reference && ` · ${p.reference}`}</small></span><strong>{money(p)}</strong>{p.status === 'VOIDED' && <Pill tone="error">Anulado</Pill>}</li>)}
          </ul>
        </section>
      )}
      {tab === 'notes' && <Notes notes={u.notes} onAdd={can('USERS', 'EDIT') ? (body) => post('/notes', body) : undefined} />}

      {open === 'pay' && <PaymentForm user={u} onClose={close} onDone={async () => { await refresh(); setNotice({ ok: true, text: 'Pago registrado. El plan ya está cargado.' }); }} />}
      {open === 'courtesy' && <Courtesy user={u} onClose={close} post={(body) => post('/plans', body)} />}
      {open === 'edit' && <Edit user={u} onClose={close} onDone={refresh} />}
      {(open === 'ENABLE' || open === 'SUSPEND' || open === 'DISABLE') && <ReasonModal {...STATUS[open]} danger={open !== 'ENABLE'} onClose={close} action={(reason) => post('/status', { action: open, reason })} />}
      {typeof open === 'object' && 'credits' in open && (
        <ReasonModal title={`Créditos de ${open.credits.name}`} intro={`Hoy tiene ${open.credits.balance}.`} confirm="Aplicar" onClose={close}
          action={(reason, d) => post('/credits', { serviceId: open.credits.serviceId, delta: Number(d.get('delta')), reason })}>
          {(f) => <Field label="Cantidad" name="delta" type="number" defaultValue={1} hint="Con signo menos, se restan" error={f.delta} />}
        </ReasonModal>
      )}
      {typeof open === 'object' && 'extend' in open && (
        <ReasonModal title={`Extender ${open.extend.name}`} intro={`Hoy vence el ${shortDate(open.extend.endsOn)}.`} confirm="Extender" onClose={close}
          action={(reason, d) => post(`/plans/${open.extend.id}/extend`, { endsOn: d.get('endsOn'), reason })}>
          {(f) => <Field label="Nuevo vencimiento" name="endsOn" type="date" min={open.extend.endsOn} error={f.endsOn} />}
        </ReasonModal>
      )}
      {typeof open === 'object' && 'cancel' in open && (
        <ReasonModal title={`Cancelar ${open.cancel.name}`} intro="Pierde el acceso y los créditos de este plan, y se cancelan las clases que reservó con él. No se puede deshacer y no devuelve dinero." confirm="Cancelar plan" danger onClose={close}
          action={(reason) => post(`/plans/${open.cancel.id}/cancel`, { reason })} />
      )}
    </div>
  );
}

function Courtesy({ user, onClose, post }: { user: UserDetailDto; onClose: () => void; post: (body: object) => Promise<void> }) {
  const { data } = useApi<PackageDto[]>('/admin/catalog/packages');
  const [packageId, setPackageId] = useState('');
  return (
    <ReasonModal title="Dar una cortesía" intro="Habilita un paquete sin cobrar." confirm="Dar cortesía" onClose={onClose}
      action={(reason, d) => post({ packageId, endsOn: d.get('endsOn'), replace: d.has('replace'), reason })}>
      {(f) => (
        <>
          <Select label="Paquete" name="packageId" value={packageId} onChange={(e) => setPackageId(e.target.value)} error={f.packageId} options={[['', 'Elegí un paquete'], ...(data ?? []).filter((p) => p.active).map((p) => [p.id, p.name])]} />
          <CurrentPlan detail={user} pack={data?.find((p) => p.id === packageId)} />
          <Field label="Vence el" name="endsOn" type="date" min={today()} error={f.endsOn} />
        </>
      )}
    </ReasonModal>
  );
}

function Edit({ user, onClose, onDone }: { user: UserDetailDto; onClose: () => void; onDone: () => Promise<unknown> }) {
  const form = useSubmit(async (d) => {
    await api(`/admin/users/${user.id}`, { name: value(d, 'name') ?? '', phone: value(d, 'phone') }, 'PATCH');
    await onDone();
    onClose();
  });
  return (
    <Modal title="Editar datos" onClose={onClose}>
      <form className="stack" onSubmit={form.onSubmit} noValidate>
        {form.error && <Notice>{form.error}</Notice>}
        <Field label="Nombre" name="name" defaultValue={user.name ?? ''} error={form.fields.name} />
        <Field label="Teléfono" name="phone" type="tel" defaultValue={user.phone ?? ''} error={form.fields.phone} />
        <div className="actions"><Button kind="text" onClick={onClose}>Volver</Button><Button type="submit" busy={form.busy}>Guardar</Button></div>
      </form>
    </Modal>
  );
}
