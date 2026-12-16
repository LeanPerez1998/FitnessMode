'use client';
import type { SettingsDto } from '@fm/domain';
import { useState } from 'react';
import { Button, Check, Field, Notice, useSubmit } from '@/components/ui';
import { api, useApi, useCan, useMe } from '@/lib/api';

export default function Settings() {
  const { data, error, mutate } = useApi<SettingsDto>('/admin/settings');
  const { data: me } = useMe();
  const [saved, setSaved] = useState(false);
  const canEdit = useCan()('SETTINGS', 'EDIT');
  const form = useSubmit(async (d) => {
    setSaved(false);
    await api('/admin/settings', { cancelHours: d.get('cancelHours') === '' ? undefined : Number(d.get('cancelHours')), autoConfirmRequests: d.has('autoConfirmRequests') }, 'PUT');
    await mutate();
    setSaved(true);
  });
  return (
    <div className="stack">
      <h1>Ajustes</h1>
      {error && <Notice>{error.message}</Notice>}
      {data && (
        <form className="card stack" onSubmit={form.onSubmit} noValidate>
          <h2>Reservas</h2>
          {form.error && <Notice>{form.error}</Notice>}
          {saved && <Notice tone="success">Guardamos los cambios. Rigen desde ahora para todas las reservas.</Notice>}
          <Field label="Horas antes para cancelar sin perder el crédito" name="cancelHours" type="number" inputMode="numeric" min={0} defaultValue={data.cancelHours} disabled={!canEdit} style={{ maxWidth: 160 }}
            hint="Después de ese límite, la lista de espera tampoco avanza sola: avisa que hay un lugar y lo toma quien reserve primero" error={form.fields.cancelHours} />
          <Check name="autoConfirmRequests" defaultChecked={data.autoConfirmRequests} disabled={!canEdit} label="Confirmar solas las sesiones 1:1 que piden los alumnos" />
          <small>La agenda del equipo usa la hora de {me?.timeZone.split('/').at(-1)?.replaceAll('_', ' ')}. Cada alumno ve la hora de su teléfono.</small>
          {canEdit && <div><Button type="submit" busy={form.busy}>Guardar</Button></div>}
        </form>
      )}
    </div>
  );
}
