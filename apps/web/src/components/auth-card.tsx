'use client';
import { useSyncExternalStore, type ReactNode } from 'react';
import { Logo } from './ui';

export const AuthCard = ({ title, intro, children, footer }: { title: string; intro?: ReactNode; children?: ReactNode; footer?: ReactNode }) => (
  <main className="auth"><div>
    <Logo />
    <div className="card stack"><div><h1>{title}</h1>{intro && <p className="muted" style={{ marginTop: 8 }}>{intro}</p>}</div>{children}</div>
    {footer && <p style={{ textAlign: 'center', marginTop: 20 }}>{footer}</p>}
  </div></main>
);

/** El token del mail viene después del #. undefined = todavía en el servidor. */
export const useHashToken = () =>
  useSyncExternalStore<string | undefined>(() => () => {}, () => window.location.hash.slice(1), () => undefined);
