'use client';
import type { TeacherDto } from '@fm/domain';
import Link from 'next/link';
import { useState } from 'react';
import { TeacherForm } from '@/components/teacher-form';
import { Button, Notice, Pill } from '@/components/ui';
import { useApi, useCan } from '@/lib/api';

export default function Teachers() {
  const { data, error, mutate } = useApi<TeacherDto[]>('/admin/teachers');
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string }>();
  const canAdd = useCan()('AGENDA', 'APPROVE');
  return (
    <div className="stack">
      <div className="row between"><div><h1>Profesores</h1><p className="muted">Qué dan, cuándo pueden y qué tienen agendado</p></div>{canAdd && <Button onClick={() => setAdding(true)}>Sumar profesor</Button>}</div>
      {error && <Notice>{error.message}</Notice>}
      {notice && <Notice tone={notice.ok ? 'success' : 'error'}>{notice.text}</Notice>}
      {data?.length === 0 && <p className="card empty">Todavía no hay profesores. Sumá al primero para armar la agenda.</p>}
      <div className="cards">
        {data?.map((t) => (
          <Link key={t.id} className="card" href={`/admin/profesores/${t.id}`}>
            <div className="row between"><h2>{t.name ?? t.email}</h2>{!t.active ? <Pill tone="neutral">Inactivo</Pill> : t.pending ? <Pill tone="warning">Invitado</Pill> : <Pill tone="success">Activo</Pill>}</div>
            <span className="muted">{t.disciplines.join(' · ') || t.services.map((s) => s.name).join(' · ')}</span>
            <small>{t.upcoming} por dar{t.active && !t.availability.length && ' · sin horarios cargados'}</small>
          </Link>
        ))}
      </div>
      {adding && <TeacherForm onClose={() => setAdding(false)} onDone={async (sent) => { setNotice(sent ? { ok: true, text: 'Le mandamos la invitación para que active su cuenta.' } : { ok: false, text: 'Quedó sumado, pero el mail no salió. Reenviá la invitación desde su ficha.' }); await mutate(); }} />}
    </div>
  );
}
