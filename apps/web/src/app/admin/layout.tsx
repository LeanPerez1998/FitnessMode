'use client';
import type { ReactNode } from 'react';
import { Shell } from '@/components/shell';

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <Shell
      allow={(me) => me.roles.includes('ADMIN') || me.roles.includes('SUPPORT')}
      nav={(me) => [
        { href: '/admin/empresas', label: 'Empresas', icon: 'company', show: (me.permissions.COMPANIES ?? 'NONE') !== 'NONE' },
        { href: '/admin/auditoria', label: 'Auditoría', icon: 'audit', show: (me.permissions.AUDIT ?? 'NONE') !== 'NONE' },
      ]}
    >{children}</Shell>
  );
}
