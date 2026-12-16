'use client';
import type { CompanyDto, PackageDto, ServiceDto, ServiceKind, Visibility } from '@fm/domain';
import Link from 'next/link';
import { useState } from 'react';
import { Button, Check, Chips, Field, Icon, Modal, Notice, Pill, Select, TextArea, useSubmit } from '@/components/ui';
import { api, decimal, money, shortDate, today, useApi, useCan, value } from '@/lib/api';
import { KIND, VISIBILITY } from '@/lib/labels';

type Open = { pack: PackageDto | null; copy?: boolean } | { service: ServiceDto | null; copy?: boolean } | { price: PackageDto };

export default function Catalog() {
  const can = useCan();
  const edit = can('CATALOG', 'EDIT');
  const [tab, setTab] = useState<'packages' | 'services'>('packages');
  const [open, setOpen] = useState<Open>();
  const [failed, setFailed] = useState<string>();
  const packages = useApi<PackageDto[]>('/admin/catalog/packages');
  const services = useApi<ServiceDto[]>('/admin/catalog/services');
  const error = packages.error ?? services.error;
  const list = packages.data ?? [];
  const close = () => setOpen(undefined);
  const refresh = () => Promise.all([packages.mutate(), services.mutate()]);

  const move = async (i: number, step: number) => {
    const ids = list.map((p) => p.id);
    [ids[i], ids[i + step]] = [ids[i + step]!, ids[i]!];
    setFailed(undefined);
    try {
      await api('/admin/catalog/packages/order', { ids }, 'PUT');
      await packages.mutate();
    } catch (e) {
      setFailed((e as Error).message);
    }
  };

  return (
    <div className="stack">
      <div className="row between">
        <div><h1>Servicios y paquetes</h1><p className="muted">Un servicio se entrega por unidad. Un paquete agrupa servicios con un precio.</p></div>
        {edit && <Button disabled={tab === 'packages' && !services.data?.some((s) => s.active)} onClick={() => setOpen(tab === 'packages' ? { pack: null } : { service: null })}>{tab === 'packages' ? 'Nuevo paquete' : 'Nuevo servicio'}</Button>}
      </div>
      <Chips label="Mostrar" value={tab} onChange={setTab} options={[{ value: 'packages', label: 'Paquetes', count: packages.data?.length }, { value: 'services', label: 'Servicios', count: services.data?.length }]} />
      {(error ?? failed) && <Notice>{error?.message ?? failed}</Notice>}

      {tab === 'packages' && packages.data?.length === 0 && <p className="card empty">{services.data?.length ? 'Todavía no hay paquetes. Creá el primero con los servicios que ya cargaste.' : 'Primero cargá los servicios que ofrecés. Después los agrupás en paquetes.'}</p>}
      {tab === 'packages' && (
        <div className="cards">
          {list.map((p, i) => (
            <section key={p.id} className="card stack" style={{ gap: 12, opacity: p.active ? 1 : 0.7 }}>
              <div className="row between"><h2>{p.name}</h2><span className="row" style={{ gap: 6 }}>{p.featured && <Pill tone="info">Destacado</Pill>}<Pill tone={p.active ? VISIBILITY[p.visibility].tone : 'error'}>{p.active ? p.company?.name ?? VISIBILITY[p.visibility].label : 'Inactivo'}</Pill></span></div>
              <div>
                {p.prices.length ? p.prices.map((x) => <div key={x.currency}><strong style={{ fontSize: '1.25rem' }}>{money(x)}</strong></div>) : <span className="muted">Sin precio</span>}
                <small>por {p.validityDays} días{!p.base && ' · se suma al plan'}</small>
              </div>
              {p.upcomingPrices.map((x) => <small key={x.currency + x.validFrom}>Desde el {shortDate(x.validFrom)}: {money(x)}</small>)}
              <ul style={{ margin: 0, paddingLeft: 18 }}>{p.items.map((x) => <li key={x.serviceId}>{x.quantity === null ? `${x.name}, ${x.kind === 'ON_DEMAND' ? 'acceso completo' : 'sin límite'}` : `${x.quantity} × ${x.name}`}</li>)}</ul>
              <small><Link href={`/admin/usuarios?paquete=${p.id}`}>Activos: {p.stats.active}</Link> · Este mes, ventas: {p.stats.soldThisMonth}, cancelaciones: {p.stats.canceledThisMonth}</small>
              {edit && (
                <div className="row" style={{ gap: 0, marginTop: 'auto' }}>
                  <Button kind="text" aria-label={`Editar ${p.name}`} onClick={() => setOpen({ pack: p })}>Editar</Button>
                  <Button kind="text" aria-label={`Cambiar el precio de ${p.name}`} onClick={() => setOpen({ price: p })}>Precio</Button>
                  <Button kind="text" aria-label={`Duplicar ${p.name}`} onClick={() => setOpen({ pack: p, copy: true })}>Duplicar</Button>
                  {p.active && <span style={{ display: 'flex', marginLeft: 'auto' }}>
                    <button type="button" className="icon-btn" aria-label={`Mostrar ${p.name} antes`} disabled={i === 0} onClick={() => move(i, -1)}><Icon name="up" /></button>
                    <button type="button" className="icon-btn" aria-label={`Mostrar ${p.name} después`} disabled={!list[i + 1]?.active} onClick={() => move(i, 1)}><Icon name="down" /></button>
                  </span>}
                </div>
              )}
            </section>
          ))}
        </div>
      )}
      {tab === 'services' && services.data && (
        <section className="card">
          {!services.data.length && <p className="empty">Todavía no hay servicios. Empezá por la clase grupal en vivo.</p>}
          <ul className="list">
            {services.data.map((s) => (
              <li key={s.id}>
                <span className="grow"><strong style={{ fontWeight: 600 }}>{s.name}</strong><small>{[KIND[s.kind], s.discipline, s.durationMin && `${s.durationMin} min`, s.capacity && `hasta ${s.capacity} personas`].filter(Boolean).join(' · ')}</small></span>
                <Pill tone={s.active ? 'success' : 'error'}>{s.active ? 'Activo' : 'Inactivo'}</Pill>
                {edit && <><Button kind="text" aria-label={`Editar ${s.name}`} onClick={() => setOpen({ service: s })}>Editar</Button><Button kind="text" aria-label={`Duplicar ${s.name}`} onClick={() => setOpen({ service: s, copy: true })}>Duplicar</Button></>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {open && 'service' in open && <ServiceForm from={open.service} copy={open.copy} onClose={close} onDone={refresh} />}
      {open && 'pack' in open && <PackageForm from={open.pack} copy={open.copy} services={services.data ?? []} onClose={close} onDone={refresh} />}
      {open && 'price' in open && <PriceForm pack={open.price} onClose={close} onDone={refresh} />}
    </div>
  );
}

const copyName = (name: string | undefined, copy?: boolean) => (name && copy ? `${name} (copia)` : name ?? '');
const number = (d: FormData, k: string) => { const v = value(d, k); return v === null ? null : Number(v); };

function ServiceForm({ from, copy, onClose, onDone }: { from: ServiceDto | null; copy?: boolean; onClose: () => void; onDone: () => Promise<unknown> }) {
  const [kind, setKind] = useState<ServiceKind>(from?.kind ?? 'GROUP_LIVE');
  const editing = from && !copy;
  const form = useSubmit(async (d) => {
    await api(`/admin/catalog/services${editing ? `/${from.id}` : ''}`, {
      name: value(d, 'name') ?? '', description: value(d, 'description'), kind, discipline: value(d, 'discipline'), durationMin: number(d, 'durationMin'), capacity: number(d, 'capacity'),
      active: editing ? d.has('active') : true,
    }, editing ? 'PUT' : 'POST');
    await onDone();
    onClose();
  });
  const f = form.fields;
  return (
    <Modal title={editing ? 'Editar servicio' : 'Nuevo servicio'} onClose={onClose}>
      <form className="stack" onSubmit={form.onSubmit} noValidate>
        {form.error && <Notice>{form.error}</Notice>}
        <Field label="Nombre" name="name" defaultValue={copyName(from?.name, copy)} error={f.name} />
        <Select label="Tipo" value={kind} onChange={(e) => setKind(e.target.value as ServiceKind)} options={KIND} />
        {kind === 'ON_DEMAND' ? <p className="muted">Se da por tiempo: mientras el plan esté vigente, la persona ve la biblioteca completa.</p> : (
          <div className="grid2">
            <Field label="Duración en minutos" name="durationMin" type="number" min={1} defaultValue={from?.durationMin ?? 45} error={f.durationMin} />
            {kind === 'GROUP_LIVE' && <Field label="Cupo" name="capacity" type="number" min={1} defaultValue={from?.capacity ?? 30} error={f.capacity} />}
          </div>
        )}
        <Field label="Disciplina (opcional)" name="discipline" defaultValue={from?.discipline ?? ''} error={f.discipline} />
        <TextArea label="Descripción (opcional)" name="description" defaultValue={from?.description ?? ''} error={f.description} />
        {editing && <Check name="active" defaultChecked={from.active} label="Activo: se puede incluir en paquetes" />}
        <div className="actions"><Button kind="text" onClick={onClose}>Volver</Button><Button type="submit" busy={form.busy}>Guardar servicio</Button></div>
      </form>
    </Modal>
  );
}

function PackageForm({ from, copy, services, onClose, onDone }: { from: PackageDto | null; copy?: boolean; services: ServiceDto[]; onClose: () => void; onDone: () => Promise<unknown> }) {
  const can = useCan();
  const editing = from && !copy;
  // 0: no incluido. null: sin límite.
  const [qty, setQty] = useState<Record<string, number | null>>(() => Object.fromEntries((from?.items ?? []).map((i) => [i.serviceId, i.quantity])));
  const [visibility, setVisibility] = useState<Visibility>(from?.visibility ?? 'PUBLIC');
  const [base, setBase] = useState(from?.base ?? true);
  const exclusive = visibility === 'COMPANY';
  const { data: companies } = useApi<CompanyDto[]>(exclusive && can('COMPANIES', 'VIEW') ? '/admin/companies' : null);
  const options = services.filter((s) => s.active || s.id in qty);
  const set = (id: string, n: number | null) => { setQty({ ...qty, [id]: n }); form.clear('items'); };
  const form = useSubmit(async (d) => {
    const body = {
      name: value(d, 'name') ?? '', description: value(d, 'description'), base: base && !exclusive, validityDays: number(d, 'validityDays'), visibility,
      companyId: exclusive ? value(d, 'companyId') : null, featured: d.has('featured'), active: editing ? d.has('active') : true,
      items: Object.entries(qty).filter(([, n]) => n !== 0).map(([serviceId, quantity]) => ({ serviceId, quantity })),
    };
    if (editing) await api(`/admin/catalog/packages/${from.id}`, body, 'PUT');
    else await api('/admin/catalog/packages', { ...body, prices: { UYU: decimal(d.get('UYU')), USD: decimal(d.get('USD')) } });
    await onDone();
    onClose();
  });
  const f = form.fields;
  const price = (c: string) => from?.prices.find((p) => p.currency === c)?.amount.replace('.', ',') ?? '';
  return (
    <Modal title={editing ? 'Editar paquete' : 'Armar paquete'} onClose={onClose}>
      <form className="stack" onSubmit={form.onSubmit} noValidate>
        {form.error && <Notice>{form.error}</Notice>}
        {editing && <Notice tone="info">Los cambios valen para las próximas ventas. Quien ya lo tiene conserva lo que compró.</Notice>}
        <Field label="Nombre" name="name" defaultValue={copyName(from?.name, copy)} error={f.name} />
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend style={{ fontWeight: 600, padding: 0 }}>Servicios incluidos</legend>
          <ul className="list">
            {options.map((s) => {
              const n = s.id in qty ? qty[s.id]! : 0;
              return (
                <li key={s.id}>
                  <span className="grow">{s.name}<small>{KIND[s.kind]}</small></span>
                  {s.kind === 'ON_DEMAND'
                    ? <Check label="Incluir" aria-label={`Incluir ${s.name}`} checked={n === null} onChange={(e) => set(s.id, e.target.checked ? null : 0)} />
                    : (
                      <div className="stepper">
                        <button type="button" className="icon-btn" aria-label={`Quitar ${s.name}`} disabled={n === 0 || n === null} onClick={() => set(s.id, n! - 1)}>−</button>
                        <output aria-live="polite">{n === null ? 'Sin límite' : n}</output>
                        <button type="button" className="icon-btn" aria-label={`Agregar ${s.name}`} disabled={n === null} onClick={() => set(s.id, n! + 1)}>+</button>
                        <button type="button" className="btn text" aria-pressed={n === null} aria-label={`${s.name} sin límite`} onClick={() => set(s.id, n === null ? 1 : null)}>{n === null ? 'Poner límite' : 'Sin límite'}</button>
                      </div>
                    )}
                </li>
              );
            })}
          </ul>
          {f.items && <small className="error">{f.items}</small>}
        </fieldset>
        <Field label="Vigencia en días" name="validityDays" type="number" min={1} max={730} defaultValue={from?.validityDays ?? 30} error={f.validityDays} />
        {!editing && (
          <div className="grid2">
            <Field label="Precio en UYU" name="UYU" inputMode="decimal" defaultValue={price('UYU')} error={f['prices.UYU']} />
            <Field label="Precio en USD (opcional)" name="USD" inputMode="decimal" defaultValue={price('USD')} error={f['prices.USD']} />
          </div>
        )}
        <Select label="Quién lo ve" value={visibility} onChange={(e) => setVisibility(e.target.value as Visibility)} options={{ PUBLIC: 'Público en la app', HIDDEN: 'Oculto: solo lo asigna el equipo', COMPANY: 'Exclusivo de una empresa' }} />
        {exclusive
          ? <Select label="Empresa" name="companyId" key={companies?.length} defaultValue={from?.company?.id} options={[['', 'Elegí la empresa'], ...(companies ?? []).map((c) => [c.id, c.name])]} error={f.companyId} hint="Se suma al plan que la empresa ya paga" />
          : <Select label="Cómo funciona" value={base ? 'base' : 'extra'} onChange={(e) => setBase(e.target.value === 'base')} options={{ base: 'Es el plan de la persona (uno a la vez)', extra: 'Se suma al plan (por ejemplo, una clase suelta)' }} />}
        <TextArea label="Descripción (opcional)" name="description" defaultValue={from?.description ?? ''} error={f.description} />
        <div>
          <Check name="featured" defaultChecked={from?.featured} label="Destacarlo en la pantalla de planes" />
          {editing && <Check name="active" defaultChecked={from.active} label="Activo: se puede vender" />}
        </div>
        <div className="actions"><Button kind="text" onClick={onClose}>Volver</Button><Button type="submit" busy={form.busy}>Guardar paquete</Button></div>
      </form>
    </Modal>
  );
}

function PriceForm({ pack, onClose, onDone }: { pack: PackageDto; onClose: () => void; onDone: () => Promise<unknown> }) {
  const form = useSubmit(async (d) => {
    await api(`/admin/catalog/packages/${pack.id}/prices`, { currency: d.get('currency'), amount: decimal(d.get('amount')) ?? '', validFrom: d.get('validFrom') });
    await onDone();
    onClose();
  });
  return (
    <Modal title={`Precio de ${pack.name}`} onClose={onClose}>
      <form className="stack" onSubmit={form.onSubmit} noValidate>
        {form.error && <Notice>{form.error}</Notice>}
        <p>Hoy: {pack.prices.map(money).join(' · ') || 'sin precio'}. El cambio no afecta a quien ya lo compró.</p>
        <div className="grid2">
          <Field label="Precio nuevo" name="amount" inputMode="decimal" error={form.fields.amount} />
          <Select label="Moneda" name="currency" options={{ UYU: 'Pesos uruguayos', USD: 'Dólares' }} />
        </div>
        <Field label="Rige desde" name="validFrom" type="date" min={today()} defaultValue={today()} error={form.fields.validFrom} />
        <div className="actions"><Button kind="text" onClick={onClose}>Volver</Button><Button type="submit" busy={form.busy}>Guardar precio</Button></div>
      </form>
    </Modal>
  );
}
