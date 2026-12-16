'use client';
import { USER_FILTERS, type BulkResultDto, type ImportResultDto, type PackageDto, type ServiceDto, type UserFilter, type UsersPageDto } from '@fm/domain';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Button, Chips, CsvButton, Field, Modal, Notice, Pager, Pill, ReasonModal, Select, useSubmit } from '@/components/ui';
import { api, query, shortDate, useApi, useCan, value } from '@/lib/api';
import { SITUATION } from '@/lib/labels';

type Outcome = { ok: boolean; text: string; rejected?: { email: string; reason: string }[] };

export default function Users() {
  const params = useSearchParams();
  const router = useRouter();
  const can = useCan();
  const [situation, setSituation] = useState<UserFilter | ''>((params.get('estado') as UserFilter | null) ?? '');
  const [expiring, setExpiring] = useState(params.has('vence'));
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [packageId, setPackageId] = useState(params.get('paquete') ?? '');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<'invite' | 'ENABLE' | 'SUSPEND' | 'credits' | undefined>(params.has('nuevo') ? 'invite' : undefined);
  const [outcome, setOutcome] = useState<Outcome>();
  const filters = { q, situation, type, packageId, expiring: expiring && 1 };
  const { data, error, mutate } = useApi<UsersPageDto>(`/admin/users?${query({ ...filters, page })}`);
  const { data: packages } = useApi<PackageDto[]>(can('CATALOG', 'VIEW') ? '/admin/catalog/packages' : null);

  /** Cambiar un filtro vuelve al principio y suelta la selección: no se actúa sobre gente que no se ve. */
  const filter = (change: () => void) => { change(); setPage(0); setSelected(new Set()); };
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const all = data?.counts ? USER_FILTERS.reduce((n, s) => n + data.counts[s], 0) : undefined;
  const people = `${selected.size} ${selected.size === 1 ? 'persona' : 'personas'}`;

  const bulk = async (path: string, body: object) => {
    const r = await api<BulkResultDto>(path, { ids: [...selected], ...body });
    setOutcome({ ok: !r.rejected.length, text: `Se aplicó a ${r.done} de ${r.done + r.rejected.length}.`, rejected: r.rejected });
    setSelected(new Set());
    await mutate();
  };
  const importCsv = async (csv: string) => {
    try {
      const r = await api<ImportResultDto & { emailSent: boolean }>('/admin/users/import', { csv });
      setOutcome({
        ok: !r.rejected.length && r.emailSent, rejected: r.rejected,
        text: `${r.added.length === 1 ? 'Se invitó a 1 persona' : `Se invitó a ${r.added.length} personas`}.${r.emailSent ? '' : ' Los mails no salieron: reenviá las invitaciones.'}`,
      });
      await mutate();
    } catch (e) {
      setOutcome({ ok: false, text: (e as Error).message });
    }
  };

  return (
    <div className="stack">
      <div className="row between">
        <div><h1>Usuarios</h1><p className="muted">Quién puede entrar y con qué plan</p></div>
        <div className="row">
          <a className="btn secondary" href={`/api/admin/users/export.csv?${query(filters)}`} download>Exportar CSV</a>
          {can('USERS', 'EDIT') && <><CsvButton onText={importCsv}>Importar CSV</CsvButton><Button onClick={() => setOpen('invite')}>Invitar usuario</Button></>}
        </div>
      </div>
      {outcome && (
        <div className={`notice ${outcome.ok ? 'success' : 'warning'}`} role="status">
          {outcome.text}
          {!!outcome.rejected?.length && <ul style={{ margin: '8px 0 0', paddingLeft: 20 }}>{outcome.rejected.map((r, i) => <li key={i}><strong>{r.email}</strong>: {r.reason}</li>)}</ul>}
        </div>
      )}
      <form className="filters" onSubmit={(e) => { e.preventDefault(); const text = value(new FormData(e.currentTarget), 'q') ?? ''; filter(() => setQ(text)); }}>
        <Field label="Buscar" name="q" type="search" placeholder="Nombre, mail o teléfono" />
        <Select label="Tipo" value={type} onChange={(e) => filter(() => setType(e.target.value))} options={{ '': 'Todos', INDIVIDUAL: 'Individual', COMPANY: 'De una empresa' }} />
        {packages && <Select label="Paquete vigente" value={packageId} onChange={(e) => filter(() => setPackageId(e.target.value))} options={[['', 'Todos'], ...packages.map((p) => [p.id, p.name])]} />}
        <Button type="submit" kind="secondary">Buscar</Button>
      </form>
      <Chips label="Estado" value={expiring ? '-' : situation} onChange={(v) => filter(() => { setExpiring(false); setSituation(v as UserFilter | ''); })}
        options={[...(expiring ? [{ value: '-', label: 'Vencen en 7 días', count: data?.total }] : []), { value: '', label: 'Todos', count: expiring ? undefined : all }, ...USER_FILTERS.map((s) => ({ value: s, label: SITUATION[s].plural, count: expiring ? undefined : data?.counts[s] }))]} />
      {error && <Notice>{error.message}</Notice>}
      {selected.size > 0 && (
        <div className="bulk" role="region" aria-label="Acciones sobre la selección">
          <strong style={{ flex: 1 }}>{people}</strong>
          <Button kind="secondary" onClick={() => setOpen('ENABLE')}>Habilitar</Button>
          <Button kind="secondary" onClick={() => setOpen('SUSPEND')}>Suspender</Button>
          {can('USERS', 'APPROVE') && <Button kind="secondary" onClick={() => setOpen('credits')}>Créditos</Button>}
          <Button kind="text" onClick={() => setSelected(new Set())}>Deseleccionar</Button>
        </div>
      )}
      {data && (
        <section className="card">
          {data.items.length === 0 && <p className="empty">No hay usuarios con ese filtro.</p>}
          <ul className="list">
            {data.items.map((u) => (
              <li key={u.id}>
                {can('USERS', 'EDIT') && <label className="check" style={{ minWidth: 32 }}><input type="checkbox" aria-label={`Seleccionar a ${u.name ?? u.email}`} checked={selected.has(u.id)} onChange={() => toggle(u.id)} /></label>}
                <Link className="grow row-link" href={`/admin/usuarios/${u.id}`}><strong style={{ fontWeight: 600 }}>{u.name ?? u.email}</strong>{u.name && <small>{u.email}</small>}</Link>
                <span className="grow">{u.planName ?? <span className="muted">Sin plan</span>}<small>{[u.companyName, u.endsOn && `${u.situation === 'EXPIRED' ? 'venció' : 'vence'} el ${shortDate(u.endsOn)}`].filter(Boolean).join(' · ')}</small></span>
                <Pill tone={SITUATION[u.situation].tone}>{SITUATION[u.situation].label}</Pill>
              </li>
            ))}
          </ul>
        </section>
      )}
      {data && <Pager page={page} size={50} total={data.total} onPage={(p) => { setPage(p); setSelected(new Set()); }} />}
      {open === 'invite' && <Invite onClose={() => setOpen(undefined)} onDone={(id) => router.push(`/admin/usuarios/${id}`)} />}
      {(open === 'ENABLE' || open === 'SUSPEND') && (
        <ReasonModal title={open === 'ENABLE' ? `Habilitar a ${people}` : `Suspender a ${people}`} confirm={open === 'ENABLE' ? 'Habilitar' : 'Suspender'} danger={open === 'SUSPEND'}
          intro={open === 'SUSPEND' ? 'Se les corta el acceso ahora mismo. Conservan su plan y su historial.' : 'Van a poder volver a entrar con su cuenta.'}
          onClose={() => setOpen(undefined)} action={(reason) => bulk('/admin/users/bulk', { action: open, reason })} />
      )}
      {open === 'credits' && <BulkCredits title={`Créditos para ${people}`} onClose={() => setOpen(undefined)} action={(body) => bulk('/admin/users/bulk-credits', body)} />}
    </div>
  );
}

function Invite({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const form = useSubmit(async (d) => {
    const r = await api<{ id: string; emailSent: boolean }>('/admin/users', { email: value(d, 'email'), name: value(d, 'name'), phone: value(d, 'phone') });
    onDone(`${r.id}?invitado=${r.emailSent ? 1 : 0}`);
  });
  return (
    <Modal title="Invitar usuario" onClose={onClose}>
      <form className="stack" onSubmit={form.onSubmit} noValidate>
        {form.error && <Notice>{form.error}</Notice>}
        <Field label="Mail" name="email" type="email" hint="Le mandamos un enlace para crear su contraseña" error={form.fields.email} />
        <Field label="Nombre (opcional)" name="name" error={form.fields.name} />
        <Field label="Teléfono (opcional)" name="phone" type="tel" error={form.fields.phone} />
        <p className="muted">Después le podés registrar un pago o dar una cortesía desde su ficha.</p>
        <div className="actions"><Button kind="text" onClick={onClose}>Volver</Button><Button type="submit" busy={form.busy}>Invitar</Button></div>
      </form>
    </Modal>
  );
}

function BulkCredits({ title, onClose, action }: { title: string; onClose: () => void; action: (body: object) => Promise<void> }) {
  const { data } = useApi<ServiceDto[]>('/admin/catalog/services');
  return (
    <ReasonModal title={title} confirm="Aplicar" onClose={onClose} intro="Se suman al plan vigente que incluya ese servicio. A quien no lo tenga no se le aplica."
      action={(reason, d) => action({ reason, serviceId: d.get('serviceId'), delta: Number(d.get('delta')) })}>
      {(f) => (
        <div className="grid2">
          <Select label="Servicio" name="serviceId" options={(data ?? []).filter((s) => s.active && s.kind !== 'ON_DEMAND').map((s) => [s.id, s.name])} error={f.serviceId} />
          <Field label="Cantidad" name="delta" type="number" defaultValue={1} hint="Con signo menos, se restan" error={f.delta} />
        </div>
      )}
    </ReasonModal>
  );
}
