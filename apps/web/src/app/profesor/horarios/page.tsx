'use client';
import type { TeacherDto } from '@fm/domain';
import { useState } from 'react';
import { Availability } from '@/components/availability';
import { Button, Notice, TextArea, useSubmit } from '@/components/ui';
import { api, useApi, value } from '@/lib/api';

export default function Schedule() {
  const { data, error, mutate } = useApi<TeacherDto>('/teacher/profile');
  const [saved, setSaved] = useState(false);
  const form = useSubmit(async (d) => { setSaved(false); await api('/teacher/bio', { bio: value(d, 'bio') }, 'PUT'); await mutate(); setSaved(true); });
  if (!data) return error ? <Notice>{error.message}</Notice> : null;
  return (
    <div className="stack">
      <h1>Mis horarios</h1>
      <Availability teacher={data} base="/teacher" canEdit onChange={mutate} />
      <form className="card stack" onSubmit={form.onSubmit} noValidate>
        <h2>Tu presentación</h2>
        {saved && <Notice tone="success">Guardamos tu presentación.</Notice>}
        {form.error && <Notice>{form.error}</Notice>}
        <TextArea label="Contá quién sos y cómo son tus clases" name="bio" defaultValue={data.bio ?? ''} hint="La ven los alumnos al reservar" error={form.fields.bio} />
        <div><Button type="submit" kind="secondary" busy={form.busy}>Guardar</Button></div>
      </form>
    </div>
  );
}
