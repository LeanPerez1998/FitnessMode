'use client';
import type { AuditDto } from '@fm/domain';
import { useState } from 'react';
import { Button, Field, Notice } from '@/components/ui';
import { dateTime, shortDate, useApi } from '@/lib/api';
import { EVENT_KIND, KIND, LEVEL, METHOD, MODULE, ROLE, SOURCE, STAGE, USER_STATUS, VISIBILITY } from '@/lib/labels';

const ACTIONS: Record<string, string> = {
  'company.created': 'Creó una empresa', 'company.licenses_expanded': 'Amplió licencias', 'company.admin_added': 'Agregó un administrador de empresa',
  'member.added': 'Agregó un usuario a la empresa', 'member.removed': 'Sacó un usuario de la empresa', 'user.activated': 'Activó su cuenta',
  'user.mfa_enabled': 'Configuró el doble factor', 'user.mfa_reset': 'Se reinició el doble factor', 'user.password_reset': 'Cambió su contraseña',
  'user.logout_everywhere': 'Cerró todas sus sesiones', 'user.role_granted': 'Sumó a alguien al equipo', 'user.role_changed': 'Cambió un rol', 'user.role_removed': 'Sacó a alguien del equipo',
  'role.permissions_changed': 'Cambió los permisos de Soporte', 'user.invited': 'Invitó a un usuario', 'user.updated': 'Editó los datos de un usuario',
  'user.status_changed': 'Cambió el estado de un usuario', 'users.exported': 'Exportó usuarios', 'plan.granted': 'Dio un plan', 'plan.extended': 'Extendió un plan',
  'plan.canceled': 'Canceló un plan', 'credits.adjusted': 'Ajustó créditos', 'payment.registered': 'Registró un pago', 'payment.voided': 'Anuló un pago',
  'payments.exported': 'Exportó pagos', 'service.created': 'Creó un servicio', 'service.updated': 'Editó un servicio', 'package.created': 'Creó un paquete',
  'package.updated': 'Editó un paquete', 'package.price_changed': 'Cambió un precio', 'package.reordered': 'Cambió el orden de los paquetes',
  'company.plan_changed': 'Cambió el paquete de una empresa', 'event.created': 'Agendó', 'event.requested': 'Propuso una clase', 'event.updated': 'Cambió una clase', 'event.canceled': 'Canceló', 'event.approved': 'Confirmó',
  'event.replacement_asked': 'Pidió un reemplazo', 'event.message_sent': 'Escribió a los inscriptos', 'event.result': 'Cargó el resultado', 'booking.created': 'Anotó a alguien en una clase', 'booking.removed': 'Sacó a alguien de una clase',
  'teacher.created': 'Sumó un profesor', 'teacher.updated': 'Editó un profesor', 'settings.updated': 'Cambió los ajustes',
  'video.updated': 'Editó un video', 'video.submitted': 'Mandó un video a revisión', 'video.published': 'Publicó un video', 'video.rejected': 'Pidió cambios en un video', 'video.archived': 'Retiró un video', 'video.deleted': 'Borró un video',
  'program.created': 'Creó un programa', 'program.updated': 'Editó un programa', 'program.published': 'Publicó un programa', 'program.unpublished': 'Dejó de publicar un programa', 'program.deleted': 'Borró un programa',
  'contact.created': 'Agregó un contacto', 'contact.updated': 'Editó un contacto', 'contact.moved': 'Movió un contacto de etapa', 'contact.converted': 'Convirtió un contacto en cliente',
};
const FACTS: Record<string, string> = {
  email: 'mail', licenses: 'licencias', role: 'rol', name: 'nombre', taxId: 'RUT', planName: 'plan', countsAsChange: 'cuenta como cambio',
  licenseHeldUntil: 'licencia retenida hasta', blockedUntil: 'mail bloqueado hasta', startsOn: 'inicio', endsOn: 'fin', adminEmail: 'administrador',
  pricePerLicense: 'precio por licencia', currency: 'moneda', autoRenew: 'renovación automática', billingEmail: 'facturación', paymentTerms: 'condiciones de pago', country: 'país',
  phone: 'teléfono', status: 'estado', source: 'tipo', credits: 'créditos', service: 'servicio', amount: 'monto', method: 'método', paidOn: 'fecha del pago', reference: 'referencia',
  kind: 'tipo', durationMin: 'minutos', capacity: 'cupo', active: 'activo', includes: 'incluye', validityDays: 'días de vigencia', visibility: 'visibilidad', base: 'es plan base',
  discipline: 'disciplina', weeks: 'semanas', startsAt: 'horario', eventKind: 'tipo', dates: 'fechas', until: 'hasta', host: 'a cargo de', outcome: 'resultado', message: 'mensaje', recipients: 'destinatarios', disciplines: 'disciplinas',
  cancelHours: 'horas para cancelar sin costo', autoConfirmRequests: 'confirmación automática', validFrom: 'rige desde', UYU: 'UYU', USD: 'USD', contactSource: 'origen', stage: 'etapa', interest: 'interés', nextAction: 'próxima acción', rows: 'filas', ...MODULE,
};
/** Cómo se lee cada código según el dato en el que aparece. */
const CODES: Record<string, Record<string, string>> = {
  role: ROLE, status: USER_STATUS, source: { PAYMENT: 'pago', COURTESY: 'cortesía' }, method: METHOD, kind: KIND, eventKind: EVENT_KIND, outcome: { DONE: 'se hizo', NO_SHOW: 'no se presentó' }, contactSource: SOURCE, stage: STAGE,
  visibility: Object.fromEntries(Object.entries(VISIBILITY).map(([k, v]) => [k, v.label])), ...Object.fromEntries(Object.keys(MODULE).map((m) => [m, LEVEL])),
};
const ENTITIES = { '': 'Todo', Company: 'Empresas', Assignment: 'Licencias', User: 'Usuarios', Payment: 'Pagos', Package: 'Paquetes', Service: 'Servicios', Contact: 'Contactos', Event: 'Agenda', Video: 'Videos', Program: 'Programas', Setting: 'Ajustes', Role: 'Permisos' };

const value = (k: string, v: unknown) => CODES[k]?.[String(v)] ?? (v === true ? 'sí' : v === false ? 'no' : typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) ? dateTime(v)
  : typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) ? shortDate(v) : String(v));
const facts = (o: unknown) => Object.entries(o as Record<string, unknown>)
  .filter(([k, v]) => v !== null && k in FACTS).map(([k, v]) => `${FACTS[k]}: ${value(k, v)}`).join(' · ');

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
