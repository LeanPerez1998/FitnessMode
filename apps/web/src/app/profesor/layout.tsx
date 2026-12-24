'use client';
import { Suspense, type ReactNode } from 'react';
import { Shell } from '@/components/shell';

export default function TeacherLayout({ children }: { children: ReactNode }) {
  return (
    <Shell allow={(me) => me.roles.includes('TEACHER')} nav={(me) => [
      { href: '/profesor/agenda', label: 'Mi agenda', icon: 'calendar', show: true },
      { href: '/profesor/horarios', label: 'Mis horarios', icon: 'clock', show: true },
      { href: '/profesor/videos', label: 'Mis videos', icon: 'video', show: me.videos },
      { href: '/inicio', label: 'Entrenar', icon: 'home', show: me.roles.includes('STUDENT') },
    ]}><Suspense>{children}</Suspense></Shell>
  );
}
