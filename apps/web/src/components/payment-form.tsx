'use client';
import type { Currency, PackageDto, UserDetailDto, UsersPageDto } from '@fm/domain';
import { useEffect, useState } from 'react';
import { api, decimal, query, shortDate, today, useApi, value } from '@/lib/api';
import { METHOD } from '@/lib/labels';
import { Button, Check, Field, Modal, Notice, Select, useSubmit } from './ui';

type Person = { id: string; email: string; name: string | null };

/** Pago manual (RF-112): registra lo cobrado y habilita el plan en el mismo paso. */
export function PaymentForm({ user, onClose, onDone }: { user?: Person; onClose: () => void; onDone: () => Promise<unknown> }) {
  const [person, setPerson] = useState(user);
  // Un mismo formulario es un mismo pago: si se reenvía, la API lo reconoce.
  const [id] = useState(() => crypto.randomUUID());
  const { data: packages } = useApi<PackageDto[]>('/admin/catalog/packages');
  const { data: detail } = useApi<UserDetailDto>(person ? `/admin/users/${person.id}` : null);
  const [packageId, setPackageId] = useState('');
  const [currency, setCurrency] = useState<Currency>('UYU');
  const [amount, setAmount] = useState('');
  const pack = packages?.find((p) => p.id === packageId);
  const choose = (pid: string, c: Currency) => {
    const p = packages?.find((x) => x.id === pid);
    const price = p?.prices.find((x) => x.currency === c) ?? p?.prices[0];
    setPackageId(pid);
    setCurrency(price?.currency === c || !price ? c : price.currency);
    setAmount(price ? price.amount.replace(/\.00$/, '').replace('.', ',') : '');
  };
  const form = useSubmit(async (d) => {
    await api('/admin/payments', {
      id, userId: person?.id ?? '', packageId, currency, amount: decimal(amount) ?? '', method: d.get('method'), paidOn: d.get('paidOn'), reference: value(d, 'reference'), replace: d.has('replace'),
    });
    await onDone();
    onClose();
  });
  const f = form.fields;
  return (
    <Modal title="Registrar pago manual" onClose={onClose}>
      <form className="stack" onSubmit={form.onSubmit} noValidate>
        {form.error && <Notice>{form.error}</Notice>}
        {person
          ? <div className="row between"><span><strong>{person.name ?? person.email}</strong>{person.name && <><br /><small>{person.email}</small></>}</span>{!user && <Button kind="text" onClick={() => setPerson(undefined)}>Cambiar</Button>}</div>
          : <PersonPicker onPick={setPerson} error={f.userId} />}
        <Select label="Paquete" name="packageId" value={packageId} onChange={(e) => { choose(e.target.value, currency); form.clear('amount'); }} error={f.packageId}
          options={[['', 'Elegí un paquete'], ...(packages ?? []).filter((p) => p.active).map((p) => [p.id, p.name])]} />
        <CurrentPlan detail={detail} pack={pack} />
        <div className="grid2">
          <Field label="Monto cobrado" name="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={f.amount} />
          <Select label="Moneda" value={currency} onChange={(e) => setCurrency(e.target.value as Currency)} options={{ UYU: 'Pesos uruguayos', USD: 'Dólares' }} />
          <Select label="Método" name="method" options={METHOD} />
          <Field label="Fecha del pago" name="paidOn" type="date" defaultValue={today()} max={today()} error={f.paidOn} />
        </div>
        <Field label="Referencia (opcional)" name="reference" hint="Número de transferencia o detalle del canje" error={f.reference} />
        <div className="actions"><Button kind="text" onClick={onClose}>Volver</Button><Button type="submit" busy={form.busy}>Registrar pago</Button></div>
      </form>
    </Modal>
  );
}

/** Si ya tiene un plan, avisa cuándo empezaría el nuevo y ofrece reemplazarlo. */
export function CurrentPlan({ detail, pack }: { detail?: UserDetailDto; pack?: PackageDto }) {
  if (!detail || !pack?.base) return null;
  if (detail.company?.contractInForce) return <Notice tone="warning">Ya tiene el plan de {detail.company.name}. Solo podés sumarle paquetes que se agregan al plan.</Notice>;
  const last = detail.plans.filter((p) => p.base && (p.state === 'ACTIVE' || p.state === 'UPCOMING')).sort((a, b) => b.endsOn.localeCompare(a.endsOn))[0];
  if (!last) return null;
  return (
    <div>
      <Notice tone="info">Ya tiene {last.name} hasta el {shortDate(last.endsOn)}. El nuevo empieza al día siguiente.</Notice>
      <Check name="replace" label="Reemplazarlo: cancelar lo que tiene y empezar hoy" />
    </div>
  );
}

export function PersonPicker({ onPick, error }: { onPick: (p: Person) => void; error?: string }) {
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);
  const { data } = useApi<UsersPageDto>(q.length >= 2 ? `/admin/users?${query({ q })}` : null);
  return (
    <div>
      <Field label="Persona" type="search" placeholder="Nombre o mail" value={text} onChange={(e) => setText(e.target.value)} error={error} />
      {data && (
        <ul className="list" aria-label="Resultados">
          {data.items.slice(0, 5).map((u) => <li key={u.id}><span className="grow"><strong style={{ fontWeight: 500 }}>{u.name ?? u.email}</strong>{u.name && <small>{u.email}</small>}</span><Button kind="secondary" aria-label={`Elegir a ${u.name ?? u.email}`} onClick={() => onPick(u)}>Elegir</Button></li>)}
          {!data.items.length && <li className="muted">No hay nadie con ese nombre o mail. Invitalo primero desde Usuarios.</li>}
        </ul>
      )}
    </div>
  );
}
