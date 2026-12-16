'use client';
import { Shell } from '@/components/shell';
import { Notice, Pill } from '@/components/ui';
import { shortDate, useMe } from '@/lib/api';

export default function Home() {
  return <Shell allow={() => true}><Access /></Shell>;
}

/** Provisorio: muestra el acceso de la persona hasta que exista la app del alumno. */
function Access() {
  const { data: me } = useMe();
  if (!me) return null;
  const { active, companyName, planName } = me.access;
  return (
    <div className="stack">
      <h1>Hola{me.name ? `, ${me.name}` : ''}</h1>
      {active && companyName && <div className="card"><span className="muted">Tu plan</span><h2>{planName}</h2><p>Te lo da {companyName}.</p></div>}
      {me.plans.toSorted((a, b) => a.startsOn.localeCompare(b.startsOn)).map((p) => (
        <section key={p.id} className="card stack">
          <div className="row between"><div><h2>{p.name}</h2><small>{p.state === 'UPCOMING' ? `Empieza el ${shortDate(p.startsOn)}` : `Vence el ${shortDate(p.endsOn)}`}</small></div>{p.state === 'UPCOMING' && <Pill tone="info">Próximo</Pill>}</div>
          <ul className="list">{p.items.map((i) => <li key={i.id}><span className="grow">{i.name}</span><strong>{i.balance === null ? 'Sin límite' : `Disponibles: ${i.balance}`}</strong></li>)}</ul>
        </section>
      ))}
      {active
        ? <p className="muted">Las clases van a aparecer acá.</p>
        : <Notice tone="info">No tenés un plan activo. Tu cuenta y tu historial siguen guardados.</Notice>}
    </div>
  );
}
