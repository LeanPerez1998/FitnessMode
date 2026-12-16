'use client';
import type { AuditDto } from '@fz/domain';
import { useState } from 'react';
import { Button, Field, Notice } from '@/components/ui';
import { dateTime, useApi } from '@/lib/api';

const ACTIONS: Record<string, string> = {
  'company.created': 'Creó una empresa', 'company.licenses_expanded': 'Amplió licencias', 'company.admin_added': 'Agregó un administrador de empresa',
  'member.added': 'Agregó un usuario a la empresa', 'member.removed': 'Sacó un usuario de la empresa', 'user.activated': 'Activó su cuenta',
  'user.mfa_enabled': 'Configuró el doble factor', 'user.mfa_reset': 'Se reinició el doble factor', 'user.password_reset': 'Cambió su contraseña',
  'user.logout_everywhere': 'Cerró todas sus sesiones', 'user.role_granted': 'Se asignó un rol',
};
const FACTS: Record<string, string> = {
  email: 'mail', licenses: 'licencias', role: 'rol', name: 'nombre', taxId: 'RUT', planName: 'plan', countsAsChange: 'cuenta como cambio',
  licenseHeldUntil: 'licencia retenida hasta', blockedUntil: 'mail bloqueado hasta', startsOn: 'inicio', endsOn: 'fin', adminEmail: 'administrador',
  pricePerLicense: 'precio por licencia', currency: 'moneda', autoRenew: 'renovación automática', billingEmail: 'facturación', paymentTerms: 'condiciones de pago', country: 'país',
};
const ENTITIES = { '': 'Todo', Company: 'Empresas', Assignment: 'Licencias', User: 'Usuarios' };

const value = (v: unknown) => v === true ? 'sí' : v === false ? 'no' : typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) ? dateTime(v) : String(v);
const facts = (o: unknown) => Object.entries(o as Record<string, unknown>)
  .filter(([k, v]) => v !== null && k in FACTS).map(([k, v]) => `${FACTS[k]}: ${value(v)}`).join(' · ');

export default function Audit() {
  const [q, setQ] = useState('');
  const [entity, setEntity] = useState('');
  const [pages, setPages] = useState<string[]>([]);
  const before = pages.at(-1);
  const query = new URLSearchParams({ ...(q && { q }), ...(entity && { entity }), ...(before && { before }) });
  const { data, error } = useApi<{ items: AuditDto[]; next: string | null }>(`/admin/audit?${query}`);
  return (
    <div className="stack">
      <div><h1>Auditoría</h1><p className="muted">Quién hizo cada cambio, cuándo y qué cambió. No se puede editar.</p></div>
      <form className="row" style={{ alignItems: 'flex-end' }} onSubmit={(e) => { e.preventDefault(); setQ(String(new FormData(e.currentTarget).get('q')).trim()); setPages([]); }}>
        <div style={{ flex: '1 1 220px' }}><Field label="Buscar por quién lo hizo o motivo" name="q" type="search" /></div>
        <div className="field" style={{ flex: '0 1 180px' }}><label htmlFor="entity">Mostrar</label><select id="entity" value={entity} onChange={(e) => { setEntity(e.target.value); setPages([]); }}>{Object.entries(ENTITIES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <Button type="submit" kind="secondary">Buscar</Button>
      </form>
      {error && <Notice>{error.message}</Notice>}
      {data && (
        <section className="card">
          {data.items.length === 0 && <p className="empty">No hay registros con ese filtro.</p>}
          <ul className="list">
            {data.items.map((a) => (
              <li key={a.id} style={{ alignItems: 'flex-start' }}>
                <span className="grow"><strong style={{ fontWeight: 600 }}>{ACTIONS[a.action] ?? a.action}</strong><small>{a.actor ?? 'Sistema'} · {dateTime(a.at)}</small>{a.reason && <small>Motivo: {a.reason}</small>}</span>
                <span className="grow">{a.before != null && <small>Antes: {facts(a.before)}</small>}{a.after != null && <small>{a.before != null && 'Después: '}{facts(a.after)}</small>}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {(pages.length > 0 || data?.next) && (
        <div className="row between">
          <Button kind="secondary" disabled={!pages.length} onClick={() => setPages(pages.slice(0, -1))}>Más recientes</Button>
          <Button kind="secondary" disabled={!data?.next} onClick={() => setPages([...pages, data!.next!])}>Más antiguos</Button>
        </div>
      )}
    </div>
  );
}
