'use client';
import type { CompanyUsersDto, ImportResultDto, MemberDto } from '@fm/domain';
import { useRef, useState, type ChangeEvent } from 'react';
import { Members, Summary } from '@/components/company';
import { Shell } from '@/components/shell';
import { Button, Field, Modal, Notice, useSubmit } from '@/components/ui';
import { api, shortDate, useApi } from '@/lib/api';

export default function CompanyPortal() {
  return <Shell allow={(me) => !!me.companyAdminOf}><Users /></Shell>;
}

type Message = { tone: 'success' | 'error' | 'warning'; text: string };
type Sent = { emailSent: boolean };

function Users() {
  const { data, error, mutate } = useApi<CompanyUsersDto>('/company/users');
  const [message, setMessage] = useState<Message>();
  const [removing, setRemoving] = useState<MemberDto>();
  const [result, setResult] = useState<ImportResultDto & Sent>();
  const [importing, setImporting] = useState(false);
  const addForm = useRef<HTMLFormElement>(null);
  const file = useRef<HTMLInputElement>(null);

  const sentOr = (sent: boolean, ok: string, email: string): Message =>
    sent ? { tone: 'success', text: ok } : { tone: 'warning', text: `${email} tiene su licencia, pero el mail no salió. Reenviá la invitación en un rato.` };

  const add = useSubmit(async (d) => {
    setMessage(undefined);
    const email = String(d.get('email'));
    const { emailSent } = await api<Sent>('/company/users', { email });
    addForm.current?.reset();
    setMessage(sentOr(emailSent, `Agregaste a ${email}. Le mandamos un mail para que entre.`, email));
    await mutate();
  });
  const resend = async (m: MemberDto) => {
    try {
      const { emailSent } = await api<Sent>(`/company/users/${m.assignmentId}/resend`, {});
      setMessage(sentOr(emailSent, `Reenviamos la invitación a ${m.email}.`, m.email));
    } catch (e) {
      setMessage({ tone: 'error', text: (e as Error).message });
    }
  };
  const upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    if (!chosen) return;
    setMessage(undefined);
    setImporting(true);
    try {
      if (chosen.size > 500_000) throw new Error('El archivo es demasiado grande. Subí un CSV de hasta 500 KB.');
      const csv = await chosen.text();
      setResult(await api('/company/users/import', { csv }));
      await mutate();
    } catch (err) {
      setMessage({ tone: 'error', text: (err as Error).message });
    } finally {
      setImporting(false);
      if (file.current) file.current.value = '';
    }
  };

  if (error && !data) return <Notice>{error.message}</Notice>;
  if (!data) return null;
  const s = data.summary;
  return (
    <div className="stack">
      <div><h1>{data.company.name}</h1><p className="muted">{data.company.planName}</p></div>
      {!data.company.contractInForce && <Notice>El contrato no está vigente: tu equipo no tiene acceso. Escribinos para renovarlo.</Notice>}
      <Summary summary={s} />
      <section className="card stack">
        <h2>Agregar personas</h2>
        <form ref={addForm} className="row" style={{ alignItems: 'flex-start' }} onSubmit={add.onSubmit} noValidate>
          <div style={{ flex: '1 1 240px' }}><Field label="Mail" name="email" type="email" autoComplete="off" error={add.fields.email} /></div>
          <div className="row beside-field">
            <Button type="submit" busy={add.busy}>Agregar</Button>
            <Button kind="secondary" busy={importing} onClick={() => file.current?.click()}>Importar CSV</Button>
          </div>
          <input ref={file} type="file" accept=".csv,text/csv,text/plain" hidden aria-label="Archivo CSV" onChange={upload} />
        </form>
        {add.error && <Notice>{add.error}</Notice>}
        {message && <Notice tone={message.tone}>{message.text}</Notice>}
        <small>Solo el mail que registres puede entrar con esa licencia.</small>
      </section>
      <Members data={data} onRemove={setRemoving} onResend={resend} />
      {removing && <Remove member={removing} overCap={s.changesUsed >= s.changesAllowed} onClose={() => setRemoving(undefined)} onDone={async (m) => { setRemoving(undefined); setMessage(m); await mutate(); }} />}
      {result && (
        <Modal title="Resultado de la importación" onClose={() => setResult(undefined)}>
          <div className="stack">
            <Notice tone={result.added.length ? 'success' : 'warning'}>{result.added.length === 1 ? 'Se agregó 1 persona.' : `Se agregaron ${result.added.length} personas.`}</Notice>
            {!result.emailSent && <Notice tone="warning">Las invitaciones no salieron. Reenvialas desde la lista en un rato.</Notice>}
            {result.rejected.length > 0 && <div><h3>No se agregaron: {result.rejected.length}</h3><ul className="list">{result.rejected.map((r, i) => <li key={i}><span className="grow">{r.email}<small>{r.reason}</small></span></li>)}</ul></div>}
            <div className="actions"><Button onClick={() => setResult(undefined)}>Listo</Button></div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Remove({ member, overCap, onClose, onDone }: { member: MemberDto; overCap: boolean; onClose: () => void; onDone: (m: Message) => Promise<void> }) {
  const form = useSubmit(async () => {
    const r = await api<{ licenseHeldUntil: string | null; blockedUntil: string | null }>(`/company/users/${member.assignmentId}`, {}, 'DELETE');
    await onDone(r.licenseHeldUntil
      ? { tone: 'warning', text: `Sacaste a ${member.email}. Su licencia queda retenida hasta el ${shortDate(r.licenseHeldUntil)}.` }
      : { tone: 'success', text: `Sacaste a ${member.email}. Su licencia ya está libre.` });
  });
  return (
    <Modal title={`¿Sacar a ${member.email}?`} onClose={onClose}>
      <form className="stack" onSubmit={form.onSubmit}>
        {form.error && <Notice>{form.error}</Notice>}
        <p>Pierde el acceso ahora mismo. Vas a poder volver a agregar a esta persona recién el mes siguiente.</p>
        {overCap && <Notice tone="warning">Ya usaste todos los cambios de este mes: la licencia no se va a poder reasignar hasta el mes siguiente.</Notice>}
        <div className="actions"><Button kind="text" onClick={onClose}>Cancelar</Button><Button kind="danger" type="submit" busy={form.busy}>Sacar</Button></div>
      </form>
    </Modal>
  );
}
