'use client';
import { Shell } from '@/components/shell';
import { Notice } from '@/components/ui';
import { useMe } from '@/lib/api';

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
      {active
        ? <div className="card stack"><div><span className="muted">Tu plan</span><h2>{planName}</h2></div><p>Te lo da {companyName}. Las clases van a aparecer acá.</p></div>
        : <Notice tone="info">No tenés un plan activo. Tu cuenta y tu historial siguen guardados.</Notice>}
    </div>
  );
}
