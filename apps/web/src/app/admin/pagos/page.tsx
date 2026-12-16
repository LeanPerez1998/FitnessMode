'use client';
import type { PackageDto, PaymentDto, PaymentsPageDto } from '@fm/domain';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { PaymentForm } from '@/components/payment-form';
import { Button, Chips, Field, Notice, Pager, Pill, ReasonModal, Select } from '@/components/ui';
import { api, money, query, shortDate, today, useApi, useCan, value } from '@/lib/api';
import { METHOD } from '@/lib/labels';

export default function Payments() {
  const can = useCan();
  const params = useSearchParams();
  const [f, setF] = useState({ q: '', status: '', method: '', currency: '', packageId: params.get('paquete') ?? '', from: `${today().slice(0, 7)}-01`, to: '' });
  const [page, setPage] = useState(0);
  const [registering, setRegistering] = useState(false);
  const [voiding, setVoiding] = useState<PaymentDto>();
  const { data, error, mutate } = useApi<PaymentsPageDto>(`/admin/payments?${query({ ...f, page })}`);
  const { data: packages } = useApi<PackageDto[]>(can('CATALOG', 'VIEW') ? '/admin/catalog/packages' : null);
  const set = (change: Partial<typeof f>) => { setF({ ...f, ...change }); setPage(0); };
  return (
    <div className="stack">
      <div className="row between">
        <div><h1>Pagos</h1><p className="muted">Lo que se cobró por transferencia, efectivo o canje</p></div>
        <div className="row">
          <a className="btn secondary" href={`/api/admin/payments/export.csv?${query(f)}`} download>Exportar CSV</a>
          {can('PAYMENTS', 'EDIT') && <Button onClick={() => setRegistering(true)}>Registrar pago</Button>}
        </div>
      </div>
      <form className="filters" onSubmit={(e) => { e.preventDefault(); set({ q: value(new FormData(e.currentTarget), 'q') ?? '' }); }}>
        <Field label="Persona o referencia" name="q" type="search" />
        <Field label="Desde" type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} />
        <Field label="Hasta" type="date" value={f.to} onChange={(e) => set({ to: e.target.value })} />
        <Select label="Método" value={f.method} onChange={(e) => set({ method: e.target.value })} options={[['', 'Todos'], ...Object.entries(METHOD)]} />
        <Select label="Moneda" value={f.currency} onChange={(e) => set({ currency: e.target.value })} options={{ '': 'Todas', UYU: 'UYU', USD: 'USD' }} />
        {packages && <Select label="Paquete" value={f.packageId} onChange={(e) => set({ packageId: e.target.value })} options={[['', 'Todos'], ...packages.map((p) => [p.id, p.name])]} />}
        <Button type="submit" kind="secondary">Buscar</Button>
      </form>
      <Chips label="Estado" value={f.status} onChange={(status) => set({ status })} options={[{ value: '', label: 'Todos' }, { value: 'APPROVED', label: 'Aprobados' }, { value: 'VOIDED', label: 'Anulados' }]} />
      {error && <Notice>{error.message}</Notice>}
      {data && data.totals.length > 0 && (
        <div className="cards">{data.totals.map((t) => <section key={t.currency + t.method} className="card stat"><span className="muted">{METHOD[t.method]} · {t.currency}</span><strong>{money(t)}</strong></section>)}</div>
      )}
      {data && (
        <section className="card">
          {!data.items.length && <p className="empty">No hay pagos con ese filtro.</p>}
          <ul className="list">
            {data.items.map((p) => (
              <li key={p.id}>
                <Link className="grow row-link" href={`/admin/usuarios/${p.user.id}`}><strong style={{ fontWeight: 600 }}>{p.user.name ?? p.user.email}</strong><small>{shortDate(p.paidOn)} · {METHOD[p.method]}{p.reference && ` · ${p.reference}`}</small></Link>
                <span className="grow">{p.packageName}</span>
                <strong>{money(p)}</strong>
                <Pill tone={p.status === 'APPROVED' ? 'success' : 'error'}>{p.status === 'APPROVED' ? 'Aprobado' : 'Anulado'}</Pill>
                {can('PAYMENTS', 'APPROVE') && p.status === 'APPROVED' && <Button kind="text" aria-label={`Anular el pago de ${p.user.name ?? p.user.email}`} onClick={() => setVoiding(p)}>Anular</Button>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {data && <Pager page={page} size={50} total={data.total} onPage={setPage} />}
      {registering && <PaymentForm onClose={() => setRegistering(false)} onDone={mutate} />}
      {voiding && (
        <ReasonModal title="Anular pago" confirm="Anular pago" danger onClose={() => setVoiding(undefined)}
          intro={`Es para corregir un error de carga. Se anula ${money(voiding)} de ${voiding.user.name ?? voiding.user.email} y se cancela su plan ${voiding.packageName}. No devuelve dinero.`}
          action={async (reason) => { await api(`/admin/payments/${voiding.id}/void`, { reason }); await mutate(); }} />
      )}
    </div>
  );
}
