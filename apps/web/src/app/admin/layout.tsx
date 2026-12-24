'use client';
import type { Me, Module } from '@fm/domain';
import { Suspense, type ReactNode } from 'react';
import { Shell } from '@/components/shell';

const sees = (me: Me, m: Module) => (me.permissions[m] ?? 'NONE') !== 'NONE';

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <Shell
      allow={(me) => me.roles.includes('ADMIN') || me.roles.includes('SUPPORT')}
      nav={(me) => [
        { href: '/admin/inicio', label: 'Inicio', icon: 'home', show: true },
        { href: '/admin/agenda', label: 'Agenda', icon: 'calendar', show: sees(me, 'AGENDA') },
        { href: '/admin/usuarios', label: 'Usuarios', icon: 'users', show: sees(me, 'USERS') },
        { href: '/admin/contactos', label: 'Contactos', icon: 'contacts', show: sees(me, 'CONTACTS') },
        { href: '/admin/profesores', label: 'Profesores', icon: 'teacher', show: sees(me, 'AGENDA') },
        { href: '/admin/videos', label: 'Videos', icon: 'video', show: me.videos && sees(me, 'VIDEOS') },
        { href: '/admin/pagos', label: 'Pagos', icon: 'payments', show: sees(me, 'PAYMENTS') },
        { href: '/admin/paquetes', label: 'Paquetes', icon: 'packages', show: sees(me, 'CATALOG') },
        { href: '/admin/empresas', label: 'Empresas', icon: 'company', show: sees(me, 'COMPANIES') },
        { href: '/admin/equipo', label: 'Equipo', icon: 'team', show: me.roles.includes('ADMIN') },
        { href: '/admin/auditoria', label: 'Auditoría', icon: 'audit', show: sees(me, 'AUDIT') },
        { href: '/admin/ajustes', label: 'Ajustes', icon: 'settings', show: sees(me, 'SETTINGS') },
      ]}
    ><Suspense>{children}</Suspense></Shell>
  );
}
