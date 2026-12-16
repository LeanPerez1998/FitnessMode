'use client';
import type { NoteDto } from '@fm/domain';
import { useRef } from 'react';
import { dateTime, value } from '@/lib/api';
import { NOTE_KIND } from '@/lib/labels';
import { Button, Notice, Select, TextArea, useSubmit } from './ui';

/** Historial interno de una persona o contacto. Solo se agrega: no se editan ni se borran. */
export function Notes({ notes, onAdd }: { notes: NoteDto[]; onAdd?: (body: object) => Promise<void> }) {
  const ref = useRef<HTMLFormElement>(null);
  const form = useSubmit(async (d) => {
    await onAdd!({ kind: d.get('kind'), body: value(d, 'body') ?? '' });
    ref.current?.reset();
  });
  return (
    <section className="card stack">
      {onAdd && (
        <form ref={ref} className="stack" onSubmit={form.onSubmit} noValidate>
          {form.error && <Notice>{form.error}</Notice>}
          <Select label="Tipo" name="kind" options={NOTE_KIND} />
          <TextArea label="Qué pasó" name="body" hint="Lo ve solo el equipo" error={form.fields.body} />
          <div><Button type="submit" kind="secondary" busy={form.busy}>Agregar al historial</Button></div>
        </form>
      )}
      <ul className="list">
        {notes.map((n) => <li key={n.id}><span className="grow"><span style={{ whiteSpace: 'pre-wrap' }}>{n.body}</span><small>{NOTE_KIND[n.kind]} · {n.author} · {dateTime(n.at)}</small></span></li>)}
        {!notes.length && <li className="muted">Todavía no hay nada en el historial.</li>}
      </ul>
    </section>
  );
}
