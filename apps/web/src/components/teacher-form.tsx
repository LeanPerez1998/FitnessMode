'use client';
import type { AgendaOptionsDto, TeacherDto } from '@fm/domain';
import { api, useApi, value } from '@/lib/api';
import { Button, Check, Field, Modal, Notice, TextArea, useSubmit } from './ui';

export function TeacherForm({ teacher, onClose, onDone }: { teacher?: TeacherDto; onClose: () => void; onDone: (emailSent: boolean) => Promise<unknown> }) {
  const { data: options } = useApi<AgendaOptionsDto>('/admin/agenda/options');
  const form = useSubmit(async (d) => {
    const body = {
      name: value(d, 'name') ?? '', bio: value(d, 'bio'), disciplines: [...new Set(String(d.get('disciplines')).split(',').map((x) => x.trim()).filter(Boolean))],
      serviceIds: d.getAll('serviceId'), active: teacher ? d.has('active') : true,
    };
    if (teacher) await api(`/admin/teachers/${teacher.id}`, body, 'PUT');
    const sent = teacher ? true : (await api<{ emailSent: boolean }>('/admin/teachers', { ...body, email: value(d, 'email') ?? '' })).emailSent;
    await onDone(sent);
    onClose();
  });
  const f = form.fields;
  return (
    <Modal title={teacher ? 'Editar profesor' : 'Sumar profesor'} onClose={onClose}>
      <form className="stack" onSubmit={form.onSubmit} noValidate>
        {form.error && <Notice>{form.error}</Notice>}
        <Field label="Nombre" name="name" defaultValue={teacher?.name ?? ''} hint="Lo ven los alumnos" error={f.name} />
        {!teacher && <Field label="Mail" name="email" type="email" hint="Le mandamos una invitación para crear su cuenta" error={f.email} />}
        <Field label="Disciplinas (opcional)" name="disciplines" defaultValue={teacher?.disciplines.join(', ') ?? ''} placeholder="Funcional, Yoga" hint="Separadas por comas" error={f.disciplines} />
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend style={{ fontWeight: 500, fontSize: '.875rem' }}>Qué puede dar</legend>
          {options?.services.map((s) => <Check key={s.id} name="serviceId" value={s.id} defaultChecked={teacher?.services.some((x) => x.id === s.id)} label={s.name} onChange={() => form.clear('serviceIds')} />)}
          {options?.services.length === 0 && <p className="muted">Primero creá un servicio en Paquetes.</p>}
          {f.serviceIds && <small className="error">{f.serviceIds}</small>}
        </fieldset>
        <TextArea label="Presentación (opcional)" name="bio" defaultValue={teacher?.bio ?? ''} hint="La ven los alumnos al reservar" error={f.bio} />
        {teacher && <Check name="active" defaultChecked={teacher.active} label="Activo: puede entrar y dar clases" />}
        <div className="actions"><Button kind="text" onClick={onClose}>Volver</Button><Button type="submit" busy={form.busy}>{teacher ? 'Guardar' : 'Invitar'}</Button></div>
      </form>
    </Modal>
  );
}
