'use client';
import type { CompanyUsersDto, MemberDto, SummaryDto } from '@fm/domain';
import { shortDate } from '@/lib/api';
import { Button, Meter, Pill } from './ui';

export function Summary({ summary: s }: { summary: SummaryDto }) {
  const left = Math.max(0, s.changesAllowed - s.changesUsed);
  return (
    <div className="cards">
      <Meter label="Licencias usadas" used={s.used} total={s.contracted} note={
        <>{s.available === 1 ? '1 libre' : `${s.available} libres`}{s.held > 0 && s.nextReleaseAt && ` · ${s.held === 1 ? '1 retenida' : `${s.held} retenidas`} hasta el ${shortDate(s.nextReleaseAt)}`}</>
      } />
      <Meter label="Cambios de este mes" used={s.changesUsed} total={s.changesAllowed} tone={left ? undefined : 'warning'}
        note={left ? 'Cada persona que sacás cuenta como un cambio' : 'Llegaste al tope: si sacás a alguien más, su licencia queda retenida hasta el mes siguiente'} />
    </div>
  );
}

export function Members({ data, onRemove, onResend }: { data: CompanyUsersDto; onRemove?: (m: MemberDto) => void; onResend?: (m: MemberDto) => void }) {
  return (
    <>
      <section className="card">
        <h2>Usuarios</h2>
        {data.members.length === 0 && <p className="empty">Todavía no hay nadie. {onRemove && 'Agregá a la primera persona con su mail.'}</p>}
        <ul className="list">
          {data.members.map((m) => (
            <li key={m.assignmentId}>
              <span className="grow"><strong style={{ fontWeight: 500 }}>{m.email}</strong><small>{m.name ? `${m.name} · ` : ''}desde el {shortDate(m.addedAt)}</small></span>
              <Pill tone={m.status === 'ACTIVE' ? 'success' : 'warning'}>{m.status === 'ACTIVE' ? 'Activo' : 'Invitado'}</Pill>
              {onResend && m.status === 'INVITED' && <Button kind="text" aria-label={`Reenviar invitación a ${m.email}`} onClick={() => onResend(m)}>Reenviar</Button>}
              {onRemove && <Button kind="danger" aria-label={`Sacar a ${m.email}`} onClick={() => onRemove(m)}>Sacar</Button>}
            </li>
          ))}
        </ul>
      </section>
      {data.blocked.length > 0 && (
        <section className="card">
          <h2>No se pueden volver a agregar todavía</h2>
          <ul className="list">{data.blocked.map((b) => <li key={b.email}><span className="grow">{b.email}</span><Pill tone="neutral">Desde el {shortDate(b.until)}</Pill></li>)}</ul>
        </section>
      )}
    </>
  );
}
