'use client';
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react';
import { ApiError } from '@/lib/api';
import { LogoMark } from './logo-mark';

const PATHS = {
  company: 'M4 20V6l8-3v17M12 9h8v11M7 9h2M7 13h2M15 13h2M15 17h2',
  audit: 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h3',
  close: 'M6 6l12 12M18 6L6 18',
  back: 'M15 6l-6 6 6 6',
  logout: 'M10 4H5v16h5M14 8l4 4-4 4M8 12h10',
};
export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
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

export const Check = ({ label, ...input }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) => (
  <label className="check"><input type="checkbox" {...input} /><span>{label}</span></label>
);

export const Notice = ({ tone = 'error', children }: { tone?: 'error' | 'success' | 'warning' | 'info'; children: ReactNode }) => (
  <p className={`notice ${tone}`} role={tone === 'error' ? 'alert' : 'status'}>{children}</p>
);
export const Pill = ({ tone, children }: { tone: 'success' | 'warning' | 'error' | 'info' | 'neutral'; children: ReactNode }) => <span className={`pill ${tone}`}>{children}</span>;

/** Estado de envío de un formulario: ocupado, error general y errores por campo. */
export function useSubmit(action: (data: FormData) => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await action(data);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, 'ERROR', 'Algo falló. Probá de nuevo.'));
    } finally {
      setBusy(false);
    }
  };
  const fields = error?.fields ?? {};
  return { busy, onSubmit, fields, error: error && !Object.keys(fields).length ? error.message : null };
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
