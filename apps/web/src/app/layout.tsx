import '@fontsource-variable/inter';
import '@fontsource-variable/plus-jakarta-sans';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { RegisterServiceWorker } from '@/components/pwa';
import './globals.css';

export const metadata: Metadata = {
  title: 'FitnessZone',
  description: 'Clases de fitness online, en vivo y grabadas.',
  icons: { icon: '/icons/192', apple: '/icons/180' },
  appleWebApp: { capable: true, title: 'FitnessZone' },
};
export const viewport: Viewport = {
  viewportFit: 'cover',
  themeColor: [{ media: '(prefers-color-scheme: light)', color: '#ffffff' }, { media: '(prefers-color-scheme: dark)', color: '#1c1e23' }],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="es"><body>{children}<RegisterServiceWorker /></body></html>;
}
