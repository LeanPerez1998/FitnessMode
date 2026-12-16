'use client';
import { CONTACT_STAGES, type ContactDetailDto, type ContactDto, type ContactImportDto, type ContactsDto, type ContactStage } from '@fm/domain';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Notes } from '@/components/notes';
import { Button, Check, Chips, CsvButton, Field, Modal, Notice, Pill, ReasonModal, Select, useSubmit } from '@/components/ui';
import { api, query, shortDate, today, useApi, useCan, value } from '@/lib/api';
import { SOURCE, STAGE } from '@/lib/labels';

const NEXT: Partial<Record<ContactStage, ContactStage>> = { NEW: 'CONTACTED', CONTACTED: 'CALL', CALL: 'TRIAL' };

export default function Contacts() {
  const can = useCan();
  const edit = can('CONTACTS', 'EDIT');
  const params = useSearchParams();
  const [f, setF] = useState({ q: '', source: '', companies: '' });
  const [view, setView] = useState<'board' | 'list'>('board');
  const [openId, setOpenId] = useState(params.get('id'));
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string; rejected?: ContactImportDto['rejected'] }>();
  const { data, error, mutate } = useApi<ContactsDto>(`/admin/contacts?${query(f)}`);

  const run = async (action: () => Promise<unknown>) => {
    setNotice(undefined);
    try { await action(); await mutate(); } catch (e) { setNotice({ ok: false, text: (e as Error).message }); }
  };
  const importCsv = (csv: string) => run(async () => {
    const r = await api<ContactImportDto>('/admin/contacts/import', { csv });
    setNotice({ ok: !r.rejected.length, text: r.added === 1 ? 'Se agregó 1 contacto.' : `Se agregaron ${r.added} contactos.`, rejected: r.rejected });
  });
  const next = (c: ContactDto) => c.nextActionOn && (
    <small className={c.nextActionOn < today() ? 'late' : ''}>{c.nextAction ?? 'Seguimiento'} · {c.nextActionOn === today() ? 'hoy' : shortDate(c.nextActionOn)}</small>
  );
  return (
    <div className="stack">
      <div className="row between">
        <div><h1>Contactos</h1><p className="muted">Personas y empresas interesadas, hasta que son clientes</p></div>
        {edit && <div className="row"><CsvButton onText={importCsv}>Importar CSV</CsvButton><Button onClick={() => setCreating(true)}>Nuevo contacto</Button></div>}
      </div>
      {notice && (
        <div className={`notice ${notice.ok ? 'success' : 'warning'}`} role="status">{notice.text}
          {!!notice.rejected?.length && <ul style={{ margin: '8px 0 0', paddingLeft: 20 }}>{notice.rejected.map((r) => <li key={r.line}>Línea {r.line}: {r.reason}</li>)}</ul>}
        </div>
      )}
      <form className="filters" onSubmit={(e) => { e.preventDefault(); setF({ ...f, q: value(new FormData(e.currentTarget), 'q') ?? '' }); }}>
        <Field label="Buscar" name="q" type="search" placeholder="Nombre, mail o teléfono" />
        <Select label="Origen" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} options={[['', 'Todos'], ...Object.entries(SOURCE)]} />
        <Select label="Mostrar" value={f.companies} onChange={(e) => setF({ ...f, companies: e.target.value })} options={{ '': 'Personas y empresas', 1: 'Solo empresas' }} />
        <Button type="submit" kind="secondary">Buscar</Button>
      </form>
      <Chips label="Vista" value={view} onChange={setView} options={[{ value: 'board', label: 'Tablero' }, { value: 'list', label: 'Lista' }]} />
      {error && <Notice>{error.message}</Notice>}
      {data && data.total > data.items.length && <Notice tone="info">Se muestran {data.items.length} de {data.total}. Usá el buscador para encontrar al resto.</Notice>}
      {data && view === 'board' && (
        <div className="board">
          {CONTACT_STAGES.map((stage) => {
            const cards = data.items.filter((c) => c.stage === stage);
            return (
              <section key={stage} aria-label={STAGE[stage]}>
                <div className="row between"><h3>{STAGE[stage]}</h3><small>{cards.length}</small></div>
                {cards.map((c) => (
                  <article key={c.id} className="card">
                    <button type="button" className="link" onClick={() => setOpenId(c.id)}>{c.name}</button>
                    {c.isCompany && <Pill tone="info">Empresa</Pill>}
                    <small>{[SOURCE[c.source], c.interest].filter(Boolean).join(' · ')}</small>
                    {next(c)}
                    {edit && NEXT[stage] && <Button kind="text" style={{ padding: 0 }} aria-label={`Pasar a ${c.name} a ${STAGE[NEXT[stage]]}`} onClick={() => run(() => api(`/admin/contacts/${c.id}/stage`, { stage: NEXT[stage] }))}>Pasar a {STAGE[NEXT[stage]]}</Button>}
                  </article>
                ))}
              </section>
            );
          })}
        </div>
      )}
      {data && view === 'list' && (
        <section className="card">
          {!data.items.length && <p className="empty">No hay contactos con ese filtro.</p>}
          <ul className="list">
            {data.items.map((c) => (
              <li key={c.id}>
                <span className="grow"><button type="button" className="link" onClick={() => setOpenId(c.id)}>{c.name}</button><small>{[c.email, c.phone].filter(Boolean).join(' · ')}</small></span>
                <span className="grow"><small>{[SOURCE[c.source], c.interest].filter(Boolean).join(' · ')}</small>{next(c)}</span>
                <Pill tone={c.stage === 'CUSTOMER' ? 'success' : c.stage === 'LOST' ? 'error' : 'neutral'}>{STAGE[c.stage]}</Pill>
              </li>
            ))}
          </ul>
        </section>
      )}
      {creating && <ContactForm onClose={() => setCreating(false)} onDone={mutate} />}
      {openId && <Detail id={openId} onClose={() => setOpenId(null)} onChange={mutate} />}
    </div>
  );
}

function ContactForm({ contact: c, onClose, onDone }: { contact?: ContactDto; onClose: () => void; onDone: () => Promise<unknown> }) {
  const form = useSubmit(async (d) => {
    await api(`/admin/contacts${c ? `/${c.id}` : ''}`, {
      name: value(d, 'name') ?? '', email: value(d, 'email'), phone: value(d, 'phone'), companyName: value(d, 'companyName'), isCompany: d.has('isCompany'), source: d.get('source'),
      interest: value(d, 'interest'), nextAction: value(d, 'nextAction'), nextActionOn: value(d, 'nextActionOn'), force: d.has('force'),
    }, c ? 'PUT' : 'POST');
    await onDone();
    onClose();
  });
  const f = form.fields;
  return (
    <Modal title={c ? 'Editar contacto' : 'Nuevo contacto'} onClose={onClose}>
      <form className="stack" onSubmit={form.onSubmit} noValidate>
        {form.error && <Notice tone={form.code === 'DUPLICATE' ? 'warning' : 'error'}>{form.error}</Notice>}
        <div className="grid2">
          <Field label="Nombre" name="name" defaultValue={c?.name} error={f.name} />
          <Select label="Origen" name="source" defaultValue={c?.source ?? 'INSTAGRAM'} options={SOURCE} />
          <Field label="Teléfono" name="phone" type="tel" defaultValue={c?.phone ?? ''} error={f.phone} />
          <Field label="Mail" name="email" type="email" defaultValue={c?.email ?? ''} error={f.email} />
          <Field label="Qué le interesa" name="interest" defaultValue={c?.interest ?? ''} error={f.interest} />
          <Field label="Dónde trabaja" name="companyName" defaultValue={c?.companyName ?? ''} error={f.companyName} />
        </div>
        <Check name="isCompany" defaultChecked={c?.isCompany} label="Es una empresa: quiere licencias para su gente" />
        <div className="grid2">
          <Field label="Próxima acción" name="nextAction" defaultValue={c?.nextAction ?? ''} error={f.nextAction} />
          <Field label="Cuándo" name="nextActionOn" type="date" defaultValue={c?.nextActionOn ?? ''} hint="Ese día aparece en Inicio" error={f.nextActionOn} />
        </div>
        {form.code === 'DUPLICATE' && <Check name="force" label="Guardarlo igual" />}
        <div className="actions"><Button kind="text" onClick={onClose}>Volver</Button><Button type="submit" busy={form.busy}>Guardar contacto</Button></div>
      </form>
    </Modal>
  );
}

function Detail({ id, onClose, onChange }: { id: string; onClose: () => void; onChange: () => Promise<unknown> }) {
  const can = useCan();
  const router = useRouter();
  const { data: c, error, mutate } = useApi<ContactDetailDto>(`/admin/contacts/${id}`);
  const [mode, setMode] = useState<'edit' | 'lost'>();
  const [failed, setFailed] = useState<string>();
  const [busy, setBusy] = useState(false);
  const edit = can('CONTACTS', 'EDIT');
  const refresh = () => Promise.all([mutate(), onChange()]);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setFailed(undefined);
    try { await action(); } catch (e) { setFailed((e as Error).message); } finally { setBusy(false); }
  };
  const move = (stage: string) => (stage === 'LOST' ? Promise.resolve(setMode('lost')) : run(async () => { await api(`/admin/contacts/${id}/stage`, { stage }); await refresh(); }));
  const convert = () => run(async () => {
    const r = await api<{ userId: string; emailSent: boolean }>(`/admin/contacts/${id}/convert`, {});
    router.push(`/admin/usuarios/${r.userId}?invitado=${r.emailSent ? 1 : 0}`);
  });
  if (!c) return error ? <Modal title="Contacto" onClose={onClose}><Notice>{error.message}</Notice></Modal> : null;
  if (mode === 'edit') return <ContactForm contact={c} onClose={() => setMode(undefined)} onDone={refresh} />;
  if (mode === 'lost') {
    return <ReasonModal title={`Marcar a ${c.name} como perdido`} confirm="Marcar como perdido" onClose={() => setMode(undefined)} action={async (reason) => { await api(`/admin/contacts/${id}/stage`, { stage: 'LOST', reason }); await refresh(); }} />;
  }
  const customer = c.stage === 'CUSTOMER';
  return (
    <Modal title={c.name} onClose={onClose}>
      <div className="stack">
        {failed && <Notice>{failed}</Notice>}
        <dl className="facts">
          <div><dt>Teléfono</dt><dd>{c.phone ? <a href={`tel:${c.phone}`}>{c.phone}</a> : 'Sin cargar'}</dd></div>
          <div><dt>Mail</dt><dd>{c.email ? <a href={`mailto:${c.email}`}>{c.email}</a> : 'Sin cargar'}</dd></div>
          <div><dt>Origen</dt><dd>{SOURCE[c.source]}</dd></div>
          <div><dt>Le interesa</dt><dd>{c.interest ?? 'Sin cargar'}</dd></div>
          {c.companyName && <div><dt>Trabaja en</dt><dd>{c.companyName}</dd></div>}
          <div><dt>Próxima acción</dt><dd>{c.nextAction || c.nextActionOn ? [c.nextAction, c.nextActionOn && shortDate(c.nextActionOn)].filter(Boolean).join(' · ') : 'Sin definir'}</dd></div>
        </dl>
        {customer
          ? <Notice tone="success">Ya es cliente. {c.userId && can('USERS', 'VIEW') && <Link href={`/admin/usuarios/${c.userId}`}>Ver su ficha</Link>}{c.companyId && can('COMPANIES', 'VIEW') && <Link href={`/admin/empresas/${c.companyId}`}>Ver la empresa</Link>}</Notice>
          : edit && <Select label="Etapa" value={c.stage} disabled={busy} onChange={(e) => move(e.target.value)} options={CONTACT_STAGES.filter((s) => s !== 'CUSTOMER').map((s) => [s, STAGE[s]])} />}
        {edit && (
          <div className="row">
            {!customer && (c.isCompany
              ? can('COMPANIES', 'EDIT') && <Link className="btn secondary" href={`/admin/empresas?contacto=${c.id}`}>Crear la cuenta de empresa</Link>
              : can('USERS', 'EDIT') && <Button busy={busy} onClick={convert}>Convertir en usuario</Button>)}
            {can('AGENDA', 'EDIT') && <Link className="btn secondary" href={`/admin/agenda?contacto=${c.id}`}>Agendar llamada</Link>}
            <Button kind="secondary" onClick={() => setMode('edit')}>Editar</Button>
          </div>
        )}
        {!customer && !c.isCompany && edit && <small>Al convertirlo le llega una invitación por mail. Se conserva todo su historial.</small>}
        <Notes notes={c.notes} onAdd={edit ? async (body) => { await api(`/admin/contacts/${id}/notes`, body); await mutate(); } : undefined} />
      </div>
    </Modal>
  );
}
