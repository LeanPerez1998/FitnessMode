'use client';
import type { DashboardDto } from '@fm/domain';
import Link from 'next/link';
import { useState } from 'react';
import { Chips, Notice, Pill } from '@/components/ui';
import { money, shortDate, today, useApi, useCan, useMe } from '@/lib/api';
import type { Tone } from '@/lib/labels';

const RANGES = [{ value: 'today', label: 'Hoy' }, { value: 'week', label: 'Semana' }, { value: 'month', label: 'Mes' }] as const;

export default function Dashboard() {
  const [range, setRange] = useState<(typeof RANGES)[number]['value']>('month');
  const { data: me } = useMe();
  const { data, error } = useApi<DashboardDto>(`/admin/dashboard?range=${range}`);
  const can = useCan();
  const todo: [string, string, number, Tone][] = [];
  if (data?.users) {
    todo.push(['Planes que vencen en los próximos 7 días', '/admin/usuarios?vence=1', data.users.expiringSoon, 'warning']);
    todo.push(['Invitaciones y cuentas sin activar', '/admin/usuarios?estado=PENDING', data.users.pending, 'info']);
  }
  if (data?.contacts) todo.push(['Contactos nuevos sin responder', '/admin/contactos', data.contacts.fresh, 'success']);
  const pending = todo.filter(([, , n]) => n > 0);
  const empty = data && !pending.length && !data.contacts?.due.length && !data.companies?.expiring.length;
  return (
    <div className="stack">
      <div className="row between">
        <div><p className="muted date">{new Date().toLocaleDateString('es-UY', { weekday: 'long', day: 'numeric', month: 'long' })}</p><h1>Hola{me?.name ? `, ${me.name}` : ''}</h1></div>
        {can('USERS', 'EDIT') && <Link className="btn secondary" href="/admin/usuarios?nuevo=1">Invitar usuario</Link>}
      </div>
      {error && <Notice>{error.message}</Notice>}
      {data && (
        <>
          <div className="cards">
            {data.income && (
              <section className="card stat">
                <span className="muted">Ingresos</span>
                {data.income.length ? data.income.map((m) => <strong key={m.currency}>{money(m)}</strong>) : <strong>0</strong>}
                <Chips label="Período de los ingresos" value={range} options={[...RANGES]} onChange={setRange} />
              </section>
            )}
            {data.users && (
              <section className="card stat">
                <span className="muted">Usuarios habilitados</span><strong>{data.users.active}</strong>
                <small>{data.users.individual} individuales · {data.users.company} de empresas</small>
              </section>
            )}
          </div>
          <section className="card">
            <h2>Requiere atención</h2>
            {empty && <p className="empty">Nada pendiente.</p>}
            <ul className="list">
              {pending.map(([label, href, n, tone]) => <li key={label}><Link className="row between row-link" style={{ flex: 1, minHeight: 32, flexWrap: 'nowrap' }} href={href}><strong style={{ fontWeight: 500 }}>{label}</strong><Pill tone={tone}>{n}</Pill></Link></li>)}
              {data.contacts?.due.map((c) => (
                <li key={c.id}><Link className="row between row-link" style={{ flex: 1, minHeight: 32, flexWrap: 'nowrap' }} href={`/admin/contactos?id=${c.id}`}>
                  <strong style={{ fontWeight: 500 }}>{c.nextAction ?? 'Seguimiento'} · {c.name}</strong><Pill tone={c.nextActionOn < today() ? 'error' : 'warning'}>{c.nextActionOn < today() ? shortDate(c.nextActionOn) : 'Hoy'}</Pill>
                </Link></li>
              ))}
              {data.companies?.expiring.map((c) => (
                <li key={c.id}><Link className="row between row-link" style={{ flex: 1, minHeight: 32, flexWrap: 'nowrap' }} href={`/admin/empresas/${c.id}`}><strong style={{ fontWeight: 500 }}>Termina el contrato de {c.name}</strong><Pill tone="warning">{shortDate(c.endsOn)}</Pill></Link></li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
