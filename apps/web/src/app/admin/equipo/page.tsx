'use client';
import { LEVELS, MODULES, type Module, type StaffRole, type TeamDto } from '@fm/domain';
import { useState } from 'react';
import { Button, Field, Modal, Notice, Pill, ReasonModal, Select, useSubmit } from '@/components/ui';
import { api, useApi, useMe, value } from '@/lib/api';
import { LEVEL, MODULE, ROLE } from '@/lib/labels';

type Member = TeamDto['members'][number];
const ROLES = { SUPPORT: ROLE.SUPPORT, ADMIN: ROLE.ADMIN };
// Configuración todavía no tiene pantalla: mostrar su permiso confundiría.
const SHOWN = MODULES.filter((m) => m !== 'SETTINGS');
const HINTS: Partial<Record<Module, string>> = {
  USERS: 'Cortesías, créditos y cancelar planes piden Todo', PAYMENTS: 'Anular un pago pide Todo',
};

export default function Team() {
  const { data: me } = useMe();
  const { data, error, mutate } = useApi<TeamDto>('/admin/team');
  const [open, setOpen] = useState<'invite' | { m: Member; action: 'role' | 'remove' | 'mfa' }>();
  const [notice, setNotice] = useState<{ ok: boolean; text: string }>();
  const close = () => setOpen(undefined);
  const invite = async (email: string | null, role: StaffRole) => {
    const { emailSent } = await api<{ emailSent: boolean }>('/admin/team', { email, role });
    setNotice(emailSent ? { ok: true, text: `Mandamos la invitación a ${email}.` } : { ok: false, text: `${email} quedó en el equipo, pero el mail no salió. Reenviá la invitación.` });
    await mutate();
  };
  const form = useSubmit(async (d) => { await invite(value(d, 'email') ?? '', d.get('role') as StaffRole); close(); });
  const permissions = useSubmit(async (d) => {
    setNotice(undefined);
    await api('/admin/team/permissions', Object.fromEntries(SHOWN.map((m) => [m, d.get(m)])), 'PUT');
    await mutate();
    setNotice({ ok: true, text: 'Permisos guardados. Ya se aplican.' });
  });
  const act = async (path: string, body: object, method: string) => { await api(`/admin/team/${path}`, body, method); await mutate(); };
  return (
    <div className="stack">
      <div className="row between">
        <div><h1>Equipo</h1><p className="muted">Quién entra a este portal y qué puede hacer</p></div>
        <Button onClick={() => setOpen('invite')}>Invitar al equipo</Button>
      </div>
      {error && <Notice>{error.message}</Notice>}
      {notice && <Notice tone={notice.ok ? 'success' : 'error'}>{notice.text}</Notice>}
      {data && (
        <>
          <section className="card">
            <ul className="list">
              {data.members.map((m) => (
                <li key={m.id}>
                  <span className="grow"><strong style={{ fontWeight: 600 }}>{m.name ?? m.email}{m.id === me?.id && ' (vos)'}</strong>{m.name && <small>{m.email}</small>}</span>
                  <Pill tone={m.role === 'ADMIN' ? 'info' : 'neutral'}>{ROLE[m.role]}</Pill>
                  {m.pending ? <Pill tone="warning">Invitado</Pill> : !m.mfa && <Pill tone="warning">Sin doble factor</Pill>}
                  {m.id !== me?.id && (
                    <span className="row" style={{ gap: 0 }}>
                      {m.pending && <Button kind="text" aria-label={`Reenviar invitación a ${m.email}`} onClick={() => invite(m.email, m.role).catch((e: Error) => setNotice({ ok: false, text: e.message }))}>Reenviar</Button>}
                      <Button kind="text" aria-label={`Cambiar el rol de ${m.email}`} onClick={() => setOpen({ m, action: 'role' })}>Cambiar rol</Button>
                      {m.mfa && <Button kind="text" aria-label={`Reiniciar el doble factor de ${m.email}`} onClick={() => setOpen({ m, action: 'mfa' })}>Reiniciar doble factor</Button>}
                      <Button kind="text" aria-label={`Sacar a ${m.email} del equipo`} onClick={() => setOpen({ m, action: 'remove' })}>Sacar</Button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
          <form className="card stack" onSubmit={permissions.onSubmit}>
            <div><h2>Qué puede hacer Soporte</h2><p className="muted">Administrador puede todo. Solo un administrador ve esta pantalla.</p></div>
            {permissions.error && <Notice>{permissions.error}</Notice>}
            <div className="grid2" key={JSON.stringify(data.support)}>
              {SHOWN.map((m) => <Select key={m} label={MODULE[m]} name={m} defaultValue={data.support[m]} hint={HINTS[m]} options={LEVELS.map((l) => [l, LEVEL[l]])} />)}
            </div>
            <div><Button type="submit" kind="secondary" busy={permissions.busy}>Guardar permisos</Button></div>
          </form>
        </>
      )}
      {open === 'invite' && (
        <Modal title="Invitar al equipo" onClose={close}>
          <form className="stack" onSubmit={form.onSubmit} noValidate>
            {form.error && <Notice>{form.error}</Notice>}
            <Field label="Mail" name="email" type="email" error={form.fields.email} />
            <Select label="Rol" name="role" options={ROLES} hint="Al entrar por primera vez configura el doble factor" />
            <div className="actions"><Button kind="text" onClick={close}>Volver</Button><Button type="submit" busy={form.busy}>Invitar</Button></div>
          </form>
        </Modal>
      )}
      {typeof open === 'object' && open.action === 'role' && (
        <ReasonModal title={`Rol de ${open.m.name ?? open.m.email}`} confirm="Cambiar rol" onClose={close} action={(reason, d) => act(`${open.m.id}/role`, { role: d.get('role'), reason }, 'PUT')}>
          {() => <Select label="Rol" name="role" defaultValue={open.m.role} options={ROLES} />}
        </ReasonModal>
      )}
      {typeof open === 'object' && open.action === 'remove' && (
        <ReasonModal title={`Sacar a ${open.m.name ?? open.m.email} del equipo`} intro="Pierde el acceso al portal ahora mismo." confirm="Sacar del equipo" danger onClose={close} action={(reason) => act(open.m.id, { reason }, 'DELETE')} />
      )}
      {typeof open === 'object' && open.action === 'mfa' && (
        <ReasonModal title={`Reiniciar el doble factor de ${open.m.name ?? open.m.email}`} intro="Es para cuando perdió el teléfono. Confirmá antes que el pedido sea suyo: se cierran sus sesiones y al volver a entrar configura un código nuevo." confirm="Reiniciar" danger onClose={close}
          action={(reason) => act(`${open.m.id}/reset-2fa`, { reason }, 'POST')} />
      )}
    </div>
  );
}
