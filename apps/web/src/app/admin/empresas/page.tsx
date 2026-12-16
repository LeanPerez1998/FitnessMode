'use client';
import type { CompanyDto, ContactDto, PackageDto } from '@fm/domain';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Button, Check, Field, Modal, Notice, Pill, Select, useSubmit } from '@/components/ui';
import { api, useApi, useCan } from '@/lib/api';

export default function Companies() {
  const { data, error } = useApi<CompanyDto[]>('/admin/companies');
  const router = useRouter();
  const contactId = useSearchParams().get('contacto');
  const contact = useApi<ContactDto>(contactId ? `/admin/contacts/${contactId}` : null);
  const [creating, setCreating] = useState(false);
  const canEdit = useCan()('COMPANIES', 'EDIT');
  return (
    <div className="stack">
      <div className="row between">
        <div><h1>Empresas</h1><p className="muted">Cuentas con licencias para sus empleados</p></div>
        {canEdit && <Button onClick={() => setCreating(true)}>Nueva empresa</Button>}
      </div>
      {error && <Notice>{error.message}</Notice>}
      {data?.length === 0 && <p className="card empty">Todavía no hay empresas. Creá la primera para darle licencias.</p>}
      <div className="cards">
        {data?.map((c) => (
          <Link key={c.id} className="card" href={`/admin/empresas/${c.id}`}>
            <div className="row between"><h2>{c.name}</h2><Pill tone={c.contractInForce ? 'success' : 'error'}>{c.contractInForce ? 'Vigente' : 'No vigente'}</Pill></div>
            <span className="muted">{c.planName}</span>
            <div className="track"><i style={{ width: `${(c.summary.used / c.summary.contracted) * 100}%` }} /></div>
            <small>{c.summary.used} de {c.summary.contracted} licencias usadas</small>
          </Link>
        ))}
      </div>
      {contact.error && <Notice>{contact.error.message}</Notice>}
      {creating && <NewCompany onClose={() => setCreating(false)} />}
      {canEdit && contact.data && <NewCompany contact={contact.data} onClose={() => router.replace('/admin/empresas')} />}
    </div>
  );
}

const COUNTRIES = { UY: 'Uruguay', AR: 'Argentina', BR: 'Brasil', CL: 'Chile', PY: 'Paraguay', US: 'Estados Unidos' };

function NewCompany({ contact, onClose }: { contact?: ContactDto; onClose: () => void }) {
  const router = useRouter();
  const { data: packages } = useApi<PackageDto[]>('/admin/catalog/packages');
  const form = useSubmit(async (d) => {
    const text = (k: string) => String(d.get(k) ?? '').trim() || undefined;
    const c = await api<CompanyDto>('/admin/companies', {
      name: text('name'), taxId: text('taxId'), country: text('country'), currency: text('currency'), billingEmail: text('billingEmail'),
      paymentTerms: text('paymentTerms'), planName: packages?.find((p) => p.id === text('packageId'))?.name, packageId: text('packageId') ?? '', pricePerLicense: text('pricePerLicense')?.replace(',', '.'),
      licenses: text('licenses') ? Number(text('licenses')) : undefined, startsOn: text('startsOn'), endsOn: text('endsOn'),
      autoRenew: d.has('autoRenew'), adminEmail: text('adminEmail'), contactId: contact?.id,
    });
    router.push(`/admin/empresas/${c.id}`);
  });
  const f = form.fields;
  return (
    <Modal title="Nueva empresa" onClose={onClose}>
      <form className="stack" onSubmit={form.onSubmit} noValidate>
        {form.error && <Notice>{form.error}</Notice>}
        <div className="grid2">
          <Field label="Razón social" name="name" defaultValue={contact?.companyName ?? contact?.name} error={f.name} />
          <Field label="RUT" name="taxId" error={f.taxId} />
          <div className="field"><label htmlFor="country">País</label><select id="country" name="country">{Object.entries(COUNTRIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
          <Field label="Mail de facturación" name="billingEmail" type="email" error={f.billingEmail} />
        </div>
        <h3>Contrato</h3>
        <div className="grid2">
          <Select label="Paquete incluido" name="packageId" hint="Lo que cada persona puede reservar por mes" error={f.packageId} options={[['', 'Elegí un paquete'], ...(packages ?? []).filter((p) => p.active).map((p) => [p.id, p.name])]} />
          <Field label="Licencias" name="licenses" type="number" min={1} inputMode="numeric" error={f.licenses} />
          <Field label="Precio por licencia (opcional)" name="pricePerLicense" inputMode="decimal" error={f.pricePerLicense} />
          <div className="field"><label htmlFor="currency">Moneda</label><select id="currency" name="currency"><option>UYU</option><option>USD</option></select></div>
          <Field label="Inicio" name="startsOn" type="date" error={f.startsOn} />
          <Field label="Fin (opcional)" name="endsOn" type="date" error={f.endsOn} />
        </div>
        <Field label="Condiciones de pago (opcional)" name="paymentTerms" error={f.paymentTerms} />
        <Check name="autoRenew" defaultChecked label="Se renueva sola al vencer" />
        <h3>Quién la administra</h3>
        <Field label="Mail del administrador de la empresa" name="adminEmail" type="email" defaultValue={contact?.email ?? undefined} hint="Le mandamos una invitación para crear su cuenta" error={f.adminEmail} />
        <div className="actions"><Button kind="text" onClick={onClose}>Cancelar</Button><Button type="submit" busy={form.busy}>Crear empresa</Button></div>
      </form>
    </Modal>
  );
}
