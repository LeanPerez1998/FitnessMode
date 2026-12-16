'use client';
import type { TeacherDto } from '@fm/domain';
import Link from 'next/link';
import { use, useState } from 'react';
import { Availability } from '@/components/availability';
import { TeacherForm } from '@/components/teacher-form';
import { Button, Icon, Notice, Pill } from '@/components/ui';
import { api, useApi, useCan } from '@/lib/api';

export default function Teacher({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: t, error, mutate } = useApi<TeacherDto>(`/admin/teachers/${id}`);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string }>();
  const can = useCan();
  if (error && !t) return <Notice>{error.message}</Notice>;
  if (!t) return null;
  const resend = async () => {
    try {
      const { emailSent } = await api<{ emailSent: boolean }>(`/admin/teachers/${id}/resend`, {});
      setNotice(emailSent ? { ok: true, text: 'Reenviamos la invitación.' } : { ok: false, text: 'El mail no salió. Probá de nuevo.' });
    } catch (e) {
      setNotice({ ok: false, text: (e as Error).message });
    }
  };
  return (
    <div className="stack">
      <Link href="/admin/profesores" className="row" style={{ gap: 4, minHeight: 48, alignSelf: 'flex-start' }}><Icon name="back" />Profesores</Link>
      <div className="row between">
        <div><div className="row"><h1>{t.name ?? t.email}</h1>{!t.active ? <Pill tone="neutral">Inactivo</Pill> : t.pending ? <Pill tone="warning">Invitado</Pill> : <Pill tone="success">Activo</Pill>}</div><p className="muted">{t.email}</p></div>
        {can('AGENDA', 'APPROVE') && <div className="row">{t.pending && <Button kind="secondary" onClick={resend}>Reenviar invitación</Button>}<Button kind="secondary" onClick={() => setEditing(true)}>Editar</Button></div>}
      </div>
      {notice && <Notice tone={notice.ok ? 'success' : 'error'}>{notice.text}</Notice>}
      <section className="card stack">
        <dl className="facts">
          <div><dt>Puede dar</dt><dd>{t.services.map((s) => s.name).join(', ')}</dd></div>
          <div><dt>Disciplinas</dt><dd>{t.disciplines.join(', ') || 'Sin definir'}</dd></div>
          <div><dt>Clases y sesiones por dar</dt><dd>{t.upcoming}</dd></div>
        </dl>
        {t.bio && <p>{t.bio}</p>}
      </section>
      <Availability teacher={t} base={`/admin/teachers/${id}`} canEdit={can('AGENDA', 'EDIT')} onChange={mutate} />
      {editing && <TeacherForm teacher={t} onClose={() => setEditing(false)} onDone={() => mutate()} />}
    </div>
  );
}
