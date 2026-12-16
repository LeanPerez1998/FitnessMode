'use client';
import type { Me } from '@fm/domain';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { api, homeFor, useMe } from '@/lib/api';
import { Icon, Logo, Modal, Notice, type IconName } from './ui';

interface NavItem { href: string; label: string; icon: IconName; show: boolean }

/** Marco de las áreas privadas. Solo orienta la navegación: los permisos los aplica la API. */
export function Shell({ allow, nav, children }: { allow: (me: Me) => boolean; nav?: (me: Me) => NavItem[]; children: ReactNode }) {
  const { data: me, error } = useMe();
  const router = useRouter();
  const path = usePathname();
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [path]);
  const signedOut = error?.status === 401;
  const ok = !signedOut && me && me.mfa === 'ok' && allow(me);

  useEffect(() => {
    if (signedOut) router.replace('/login');
    else if (me && !ok) router.replace(homeFor(me));
  }, [signedOut, me, ok, router]);

  if (error && !signedOut && !me) return <div className="auth"><Notice>{error.message}</Notice></div>;
  if (!ok) return null;
  const items = nav?.(me).filter((i) => i.show) ?? [];
  // En el teléfono entran cinco: el resto queda en Más.
  const inBar = items.length > 5 ? 4 : 5;
  const current = (i: NavItem) => (path.startsWith(i.href) ? 'page' as const : undefined);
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
          {items.map((i, n) => <Link key={i.href} href={i.href} className={n >= inBar ? 'extra' : undefined} aria-current={current(i)}><Icon name={i.icon} />{i.label}</Link>)}
          {items.length > inBar && <button type="button" aria-haspopup="dialog" aria-current={items.slice(inBar).some(current) ? 'true' : undefined} onClick={() => setMore(true)}><Icon name="more" />Más</button>}
        </nav>
      )}
      <main>{children}</main>
      {more && (
        <Modal title="Más" onClose={() => setMore(false)}>
          <ul className="list">{items.slice(inBar).map((i) => <li key={i.href}><Link className="row row-link" style={{ flex: 1, minHeight: 32 }} href={i.href} onClick={() => setMore(false)}><Icon name={i.icon} /><strong style={{ fontWeight: 500 }}>{i.label}</strong></Link></li>)}</ul>
        </Modal>
      )}
    </div>
  );
}
