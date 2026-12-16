'use client';
import type { Me } from '@fz/domain';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { api, homeFor, useMe } from '@/lib/api';
import { Icon, Logo, Notice } from './ui';

interface NavItem { href: string; label: string; icon: 'company' | 'audit'; show: boolean }

/** Marco de las áreas privadas. Solo orienta la navegación: los permisos los aplica la API. */
export function Shell({ allow, nav, children }: { allow: (me: Me) => boolean; nav?: (me: Me) => NavItem[]; children: ReactNode }) {
  const { data: me, error } = useMe();
  const router = useRouter();
  const path = usePathname();
  const signedOut = error?.status === 401;
  const ok = !signedOut && me && me.mfa === 'ok' && allow(me);

  useEffect(() => {
    if (signedOut) router.replace('/login');
    else if (me && !ok) router.replace(homeFor(me));
  }, [signedOut, me, ok, router]);

  if (error && !signedOut && !me) return <div className="auth"><Notice>{error.message}</Notice></div>;
  if (!ok) return null;
  const items = nav?.(me).filter((i) => i.show) ?? [];
  const logout = async () => {
    await api('/auth/logout', {}).catch(() => {});
    // Recarga completa: no queda en memoria ningún dato de la sesión anterior.
    window.location.assign('/login');
  };
  return (
    <div className={`shell ${items.length ? 'side' : ''}`}>
      <header>
        <Logo />
        <div className="row" style={{ flexWrap: 'nowrap', minWidth: 0 }}>
          <span className="who">{me.name ?? me.email}</span>
          <button type="button" className="icon-btn" aria-label="Cerrar sesión" title="Cerrar sesión" onClick={logout}><Icon name="logout" /></button>
        </div>
      </header>
      {items.length > 0 && (
        <nav aria-label="Principal">
          {items.map((i) => <Link key={i.href} href={i.href} aria-current={path.startsWith(i.href) ? 'page' : undefined}><Icon name={i.icon} />{i.label}</Link>)}
        </nav>
      )}
      <main>{children}</main>
    </div>
  );
}
