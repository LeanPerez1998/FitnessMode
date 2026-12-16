'use client';
import type { CompanyDto, CompanyUsersDto } from '@fz/domain';
import Link from 'next/link';
import { use, useState } from 'react';
import { Members, Summary } from '@/components/company';
import { Button, Field, Icon, Modal, Notice, Pill, useSubmit } from '@/components/ui';
import { api, shortDate, useApi, useMe } from '@/lib/api';

export default function Company({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: c, error, mutate } = useApi<CompanyDto>(`/admin/companies/${id}`);
  const users = useApi<CompanyUsersDto>(`/admin/companies/${id}/users`);
  const { data: me } = useMe();
  const [open, setOpen] = useState<'licenses' | 'admin'>();
  const [notice, setNotice] = useState<{ ok: boolean; text: string }>();
  const canEdit = ['EDIT', 'APPROVE'].includes(me?.permissions.COMPANIES ?? '');
  const close = () => setOpen(undefined);

  const invite = async (email: string) => {
    const { emailSent } = await api<{ emailSent: boolean }>(`/admin/companies/${id}/admins`, { email });
    setNotice(emailSent ? { ok: true, text: `Mandamos la invitación a ${email}.` } : { ok: false, text: `${email} quedó agregado, pero el mail no salió. Reenviá la invitación.` });
    await mutate();
  };
  const admin = useSubmit(async (d) => { await invite(String(d.get('email'))); close(); });
  const expand = useSubmit(async (d) => {
    await api(`/admin/companies/${id}/licenses`, { total: Number(d.get('total')), reason: d.get('reason') });
    close();
    await Promise.all([mutate(), users.mutate()]);
  });

  if (error && !c) return <Notice>{error.message}</Notice>;
  if (!c) return null;
  return (
    <div className="stack">
      <Link href="/admin/empresas" className="row" style={{ gap: 4, minHeight: 48, alignSelf: 'flex-start' }}><Icon name="back" />Empresas</Link>
      <div className="row between">
        <div className="row"><h1>{c.name}</h1><Pill tone={c.contractInForce ? 'success' : 'error'}>{c.contractInForce ? 'Contrato vigente' : 'Contrato no vigente'}</Pill></div>
        {canEdit && <Button onClick={() => setOpen('licenses')}>Ampliar licencias</Button>}
      </div>
      {notice && <Notice tone={notice.ok ? 'success' : 'error'}>{notice.text}</Notice>}
      <Summary summary={c.summary} />
      <section className="card stack">
        <h2>Contrato</h2>
        <dl className="facts">
          <div><dt>Plan</dt><dd>{c.planName}</dd></div>
          <div><dt>Precio por licencia</dt><dd>{c.pricePerLicense ? `${c.currency} ${c.pricePerLicense}` : 'Sin definir'}</dd></div>
          <div><dt>Vigencia</dt><dd>{shortDate(c.startsOn)} – {c.endsOn ? shortDate(c.endsOn) : 'sin fin'}{c.endsOn && c.autoRenew ? ' · se renueva sola' : ''}</dd></div>
          <div><dt>RUT</dt><dd>{c.taxId}</dd></div>
          <div><dt>Facturación</dt><dd>{c.billingEmail}</dd></div>
          <div><dt>Condiciones de pago</dt><dd>{c.paymentTerms ?? 'Sin definir'}</dd></div>
        </dl>
      </section>
      <section className="card">
        <div className="row between"><h2>Administradores</h2>{canEdit && <Button kind="text" onClick={() => setOpen('admin')}>Agregar</Button>}</div>
        <ul className="list">
          {c.admins.map((a) => (
            <li key={a.email}><span className="grow">{a.email}</span><Pill tone={a.pending ? 'warning' : 'success'}>{a.pending ? 'Invitado' : 'Activo'}</Pill>
              {a.pending && canEdit && <Button kind="text" aria-label={`Reenviar invitación a ${a.email}`} onClick={() => invite(a.email).catch((e: Error) => setNotice({ ok: false, text: e.message }))}>Reenviar</Button>}</li>
          ))}
        </ul>
      </section>
      {users.data && <Members data={users.data} />}
      {open === 'licenses' && (
        <Modal title="Ampliar licencias" onClose={close}>
          <form className="stack" onSubmit={expand.onSubmit} noValidate>
            {expand.error && <Notice>{expand.error}</Notice>}
            <Field label="Total de licencias" name="total" type="number" min={c.summary.contracted + 1} defaultValue={c.summary.contracted + 1} hint={`Hoy tiene ${c.summary.contracted}. Solo se pueden reducir al renovar.`} error={expand.fields.total} />
            <Field label="Motivo" name="reason" hint="Queda en el log de auditoría" error={expand.fields.reason} />
            <div className="actions"><Button kind="text" onClick={close}>Cancelar</Button><Button type="submit" busy={expand.busy}>Ampliar</Button></div>
          </form>
        </Modal>
      )}
      {open === 'admin' && (
        <Modal title="Agregar administrador" onClose={close}>
          <form className="stack" onSubmit={admin.onSubmit} noValidate>
            {admin.error && <Notice>{admin.error}</Notice>}
            <Field label="Mail" name="email" type="email" error={admin.fields.email} />
            <div className="actions"><Button kind="text" onClick={close}>Cancelar</Button><Button type="submit" busy={admin.busy}>Invitar</Button></div>
          </form>
        </Modal>
      )}
    </div>
  );
}
