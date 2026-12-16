'use client';
import type { TeacherDto } from '@fm/domain';
import { useState } from 'react';
import { api, shortDate, today, value } from '@/lib/api';
import { WEEKDAYS } from '@/lib/labels';
import { Button, Field, Icon, Notice, useSubmit } from './ui';

type Rule = TeacherDto['availability'][number];

/** Semana que se repite y días que no puede. La usan el profesor y el equipo. */
export function Availability({ teacher, base, canEdit, onChange }: { teacher: TeacherDto; base: string; canEdit: boolean; onChange: () => Promise<unknown> }) {
  const [rules, setRules] = useState<Rule[]>(teacher.availability);
  const [state, setState] = useState<{ busy?: boolean; ok?: string; error?: string }>({});
  const [off, setOff] = useState<{ ok: boolean; text: string }>();
  const change = (i: number, patch: Partial<Rule>) => { setState({}); setRules(rules.map((r, j) => (i === j ? { ...r, ...patch } : r))); };
  const save = async () => {
    setState({ busy: true });
    try {
      // En el campo de hora, medianoche como fin se escribe 00:00.
      await api(`${base}/availability`, { rules: rules.map((r) => ({ ...r, to: r.to === '00:00' ? '24:00' : r.to })) }, 'PUT');
      await onChange();
      setState({ ok: 'Guardamos los horarios.' });
    } catch (e) {
      setState({ error: (e as Error).message });
    }
  };
  const add = useSubmit(async (d) => {
    setOff(undefined);
    const { affected } = await api<{ affected: number }>(`${base}/time-off`, { startsOn: value(d, 'startsOn'), endsOn: value(d, 'endsOn') ?? value(d, 'startsOn'), note: value(d, 'note') });
    setOff(affected ? { ok: false, text: `Quedó cargado. Ojo: esos días hay ${affected} ${affected === 1 ? 'clase agendada' : 'clases agendadas'}. Hay que pedir reemplazo o cancelarlas.` } : { ok: true, text: 'Quedó cargado.' });
    await onChange();
  });
  const remove = async (id: string) => {
    try { await api(`${base}/time-off/${id}`, undefined, 'DELETE'); setOff(undefined); await onChange(); } catch (e) { setOff({ ok: false, text: (e as Error).message }); }
  };
  return (
    <>
      <section className="card stack">
        <div><h2>Horarios disponibles</h2><p className="muted">Se repiten todas las semanas. Dentro de estos horarios se arman las clases y los alumnos piden sesiones 1:1.</p></div>
        {state.error && <Notice>{state.error}</Notice>}
        {state.ok && <Notice tone="success">{state.ok}</Notice>}
        <ul className="list">
          {WEEKDAYS.map((name, w) => (
            <li key={name} style={{ alignItems: 'flex-start' }}>
              <strong style={{ width: 96, paddingTop: 12, fontWeight: 500 }}>{name}</strong>
              <div className="stack" style={{ gap: 8, flex: 1 }}>
                {rules.map((r, i) => r.weekday === w + 1 && (
                  <div key={i} className="range">
                    <input type="time" aria-label={`${name}, desde`} value={r.from} disabled={!canEdit} onChange={(e) => change(i, { from: e.target.value })} /> a
                    <input type="time" aria-label={`${name}, hasta`} value={r.to === '24:00' ? '00:00' : r.to} disabled={!canEdit} onChange={(e) => change(i, { to: e.target.value })} />
                    {canEdit && <button type="button" className="icon-btn" aria-label={`Quitar horario del ${name.toLowerCase()}`} onClick={() => { setState({}); setRules(rules.filter((_, j) => j !== i)); }}><Icon name="close" /></button>}
                  </div>
                ))}
                {canEdit
                  ? <div><Button kind="text" onClick={() => { setState({}); setRules([...rules, { weekday: w + 1, from: '09:00', to: '12:00' }]); }}>Agregar horario</Button></div>
                  : !rules.some((r) => r.weekday === w + 1) && <span className="muted" style={{ paddingTop: 12 }}>No disponible</span>}
              </div>
            </li>
          ))}
        </ul>
        {canEdit && <div><Button busy={state.busy} onClick={save}>Guardar horarios</Button></div>}
      </section>
      <section className="card stack">
        <div><h2>Días que no puede</h2><p className="muted">Vacaciones, feriados o licencias.</p></div>
        {off && <Notice tone={off.ok ? 'success' : 'warning'}>{off.text}</Notice>}
        <ul className="list">
          {teacher.timeOff.map((t) => (
            <li key={t.id}><span className="grow">{shortDate(t.startsOn)}{t.endsOn !== t.startsOn && ` – ${shortDate(t.endsOn)}`}{t.note && <small>{t.note}</small>}</span>
              {canEdit && <Button kind="text" aria-label={`Quitar ${shortDate(t.startsOn)}`} onClick={() => remove(t.id)}>Quitar</Button>}</li>
          ))}
          {!teacher.timeOff.length && <li className="muted">No hay días cargados.</li>}
        </ul>
        {canEdit && (
          <form className="stack" onSubmit={async (e) => { const el = e.currentTarget; await add.onSubmit(e); el.reset(); }} noValidate>
            {add.error && <Notice>{add.error}</Notice>}
            <div className="grid2">
              <Field label="Desde" name="startsOn" type="date" min={today()} error={add.fields.startsOn} />
              <Field label="Hasta (opcional)" name="endsOn" type="date" min={today()} error={add.fields.endsOn} />
              <Field label="Detalle (opcional)" name="note" error={add.fields.note} />
            </div>
            <div><Button type="submit" kind="secondary" busy={add.busy}>Agregar días</Button></div>
          </form>
        )}
      </section>
    </>
  );
}
