'use client';
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type FormEvent, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { ApiError } from '@/lib/api';
import type { Tone } from '@/lib/labels';
import { LogoMark } from './logo-mark';

const PATHS = {
  company: 'M4 20V6l8-3v17M12 9h8v11M7 9h2M7 13h2M15 13h2M15 17h2',
  audit: 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h3',
  home: 'M4 11l8-6 8 6v8a1 1 0 01-1 1h-4v-6h-6v6H5a1 1 0 01-1-1z',
  users: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c1-4 4-6 7-6s6 2 7 6M17 4a4 4 0 010 7M19 15c2 1 3 3 3 6',
  contacts: 'M4 5h16v11H9l-5 4zM8 9h8M8 12h5',
  packages: 'M4 8l8-4 8 4-8 4zM4 8v8l8 4 8-4V8M12 12v8',
  payments: 'M3 6h18v13H3zM3 10h18M7 15h4',
  team: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6zM9 12l2 2 4-4',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  teacher: 'M4 9v6M7 6v12M17 6v12M20 9v6M7 12h10',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M6 15v4',
  clock: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2',
  more: 'M5 10.5a1.5 1.5 0 100 3 1.5 1.5 0 000-3zM12 10.5a1.5 1.5 0 100 3 1.5 1.5 0 000-3zM19 10.5a1.5 1.5 0 100 3 1.5 1.5 0 000-3z',
  up: 'M12 19V6M6 12l6-6 6 6',
  down: 'M12 5v13M6 12l6 6 6-6',
  close: 'M6 6l12 12M18 6L6 18',
  back: 'M15 6l-6 6 6 6',
  logout: 'M10 4H5v16h5M14 8l4 4-4 4M8 12h10',
  mic: 'M12 3a3 3 0 00-3 3v5a3 3 0 006 0V6a3 3 0 00-3-3zM5 11a7 7 0 0014 0M12 18v3',
  micOff: 'M9 9v2a3 3 0 005 2.2M15 10V6a3 3 0 00-5.8-1M5 11a7 7 0 0011 5.7M19 11a7 7 0 01-.6 2.8M12 18v3M4 4l16 16',
  muteAll: 'M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6',
  camera: 'M3 7h13v11H3zM16 11l5-3v9l-5-3',
  cameraOff: 'M8 7h8v8M16 11l5-3v9l-3-1.8M14 18H3V7M4 3l16 18',
  screen: 'M3 5h18v12H3zM9 21h6M12 14V8M9 11l3-3 3 3',
  music: 'M9 18V6l10-2v12M9 18a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0zM19 16a2.5 2.5 0 11-5 0 2.5 2.5 0 015 0z',
  mirror: 'M12 3v18M8 8l-5 8h5zM16 8l5 8h-5z',
  hand: 'M8 13V6a1.5 1.5 0 013 0v5V4.5a1.5 1.5 0 013 0V11V6a1.5 1.5 0 013 0v8c0 4-2 7-6 7-3 0-4.5-1.5-6-4l-2-4a1.5 1.5 0 012.5-1.5z',
  video: 'M4 5h16v14H4zM10 9l5 3-5 3z',
  upload: 'M12 16V4M7 9l5-5 5 5M4 15v5h16v-5',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z',
  hangup: 'M3 15c5-5 13-5 18 0l-2 3-4-2v-3a10 10 0 00-6 0v3l-4 2z',
};
export type IconName = keyof typeof PATHS;
export const Icon = ({ name }: { name: IconName }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
);

export const Logo = () => <span className="logo"><i><LogoMark size={28} /></i>FitnessMode</span>;

export function Button({ kind = 'primary', busy, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'primary' | 'secondary' | 'danger' | 'text'; busy?: boolean }) {
  return <button type="button" {...rest} className={`btn ${kind}`} disabled={busy || rest.disabled} aria-busy={busy}>{busy ? 'Un momento…' : children}</button>;
}

export function Field({ label, error, hint, ...input }: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string; hint?: string }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-invalid={!!error} aria-describedby={error || hint ? `${id}-h` : undefined} {...input} />
      {(error || hint) && <small id={`${id}-h`} className={error ? 'error' : ''}>{error ?? hint}</small>}
    </div>
  );
}

export function Select({ label, error, hint, options, ...select }: SelectHTMLAttributes<HTMLSelectElement> & { label: string; error?: string; hint?: string; options: Record<string, string> | string[][] }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} aria-invalid={!!error} aria-describedby={error || hint ? `${id}-h` : undefined} {...select}>
        {(Array.isArray(options) ? options : Object.entries(options)).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      {(error || hint) && <small id={`${id}-h`} className={error ? 'error' : ''}>{error ?? hint}</small>}
    </div>
  );
}

export function TextArea({ label, error, hint, ...input }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; error?: string; hint?: string }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <textarea id={id} rows={3} aria-invalid={!!error} aria-describedby={error || hint ? `${id}-h` : undefined} {...input} />
      {(error || hint) && <small id={`${id}-h`} className={error ? 'error' : ''}>{error ?? hint}</small>}
    </div>
  );
}

/** Opciones excluyentes, en fila. Se desplaza de costado si no entra. */
export function Chips<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string; count?: number }[]; onChange: (v: T) => void }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map((o) => <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}{o.count !== undefined && <span>{o.count}</span>}</button>)}
    </div>
  );
}

export const Check = ({ label, ...input }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) => (
  <label className="check"><input type="checkbox" {...input} /><span>{label}</span></label>
);

export const Notice = ({ tone = 'error', children }: { tone?: 'error' | 'success' | 'warning' | 'info'; children: ReactNode }) => (
  <p className={`notice ${tone}`} role={tone === 'error' ? 'alert' : 'status'}>{children}</p>
);
export const Pill = ({ tone, children }: { tone: Tone; children: ReactNode }) => <span className={`pill ${tone}`}>{children}</span>;

/** Estado de envío de un formulario: ocupado, error general y errores por campo. */
export function useSubmit(action: (data: FormData) => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [touched, setTouched] = useState<string[]>([]);
  /** El error de un campo se va cuando la persona lo corrige. */
  const clear = (name: string) => setTouched((t) => [...t, name]);
  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    e.currentTarget.oninput = (ev) => clear((ev.target as HTMLInputElement).name);
    setBusy(true);
    setError(null);
    setTouched([]);
    try {
      await action(data);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'ERROR', 'Algo falló. Probá de nuevo.'));
    } finally {
      setBusy(false);
    }
  };
  const all = error?.fields ?? {};
  // La API nombra "prices.UYU" lo que el formulario llama "UYU".
  const fields = Object.fromEntries(Object.entries(all).filter(([k]) => !touched.includes(k.split('.').pop()!)));
  return { busy, onSubmit, clear, fields, error: error && !Object.keys(all).length ? error.message : null, code: error?.code };
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { if (e.target === ref.current) { e.preventDefault(); onClose(); } }}>
      <header><h2 id={id}>{title}</h2><button type="button" className="icon-btn" aria-label="Cerrar" onClick={onClose}><Icon name="close" /></button></header>
      {children}
    </dialog>
  );
}

/** Acción que pide motivo: queda en el log de auditoría. `children` suma campos propios. */
export function ReasonModal({ title, intro, confirm, danger, onClose, action, children }: {
  title: string; intro?: ReactNode; confirm: string; danger?: boolean; onClose: () => void;
  action: (reason: string, data: FormData) => Promise<void>; children?: (fields: Record<string, string>) => ReactNode;
}) {
  const form = useSubmit(async (d) => { await action(String(d.get('reason') ?? ''), d); onClose(); });
  return (
    <Modal title={title} onClose={onClose}>
      <form className="stack" onSubmit={form.onSubmit} noValidate>
        {form.error && <Notice>{form.error}</Notice>}
        {intro && <p>{intro}</p>}
        {children?.(form.fields)}
        <Field label="Motivo" name="reason" hint="Queda en el log de auditoría" error={form.fields.reason} />
        <div className="actions"><Button kind="text" onClick={onClose}>Volver</Button><Button type="submit" kind={danger ? 'danger' : 'primary'} busy={form.busy}>{confirm}</Button></div>
      </form>
    </Modal>
  );
}

/** Elige un CSV y manda su contenido. Se puede volver a elegir el mismo archivo. */
export function CsvButton({ children, onText }: { children: ReactNode; onText: (csv: string) => Promise<void> }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <input ref={ref} type="file" accept=".csv,text/csv,text/plain" hidden onChange={async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        setBusy(true);
        try { await onText(await readCsv(file)); } finally { setBusy(false); }
      }} />
      <Button kind="secondary" busy={busy} onClick={() => ref.current!.click()}>{children}</Button>
    </>
  );
}

/** Excel en Windows suele guardar el CSV en Windows-1252, no en UTF-8. */
async function readCsv(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

export function Pager({ page, size, total, onPage }: { page: number; size: number; total: number; onPage: (p: number) => void }) {
  if (total <= size) return null;
  return (
    <div className="row between">
      <Button kind="secondary" disabled={!page} onClick={() => onPage(page - 1)}>Anteriores</Button>
      <small>{page * size + 1}–{Math.min(total, (page + 1) * size)} de {total}</small>
      <Button kind="secondary" disabled={(page + 1) * size >= total} onClick={() => onPage(page + 1)}>Siguientes</Button>
    </div>
  );
}

export function Meter({ label, used, total, note, tone }: { label: string; used: number; total: number; note?: ReactNode; tone?: 'warning' }) {
  return (
    <section className="card meter">
      <span className="muted">{label}</span>
      <strong>{used}<em> / {total}</em></strong>
      <div className="track" role="img" aria-label={`${label}: ${used} de ${total}`}><i className={tone} style={{ width: `${Math.min(100, (used / total) * 100)}%` }} /></div>
      {note && <small>{note}</small>}
    </section>
  );
}
