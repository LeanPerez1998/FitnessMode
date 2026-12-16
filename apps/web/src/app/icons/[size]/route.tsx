import { ImageResponse } from 'next/og';
import { LogoMark } from '@/components/logo-mark';

// El isotipo ocupa el 62 %: queda dentro de la zona segura de los íconos de Android.
export const dynamic = 'force-static';
export const dynamicParams = false;
export const generateStaticParams = () => [{ size: '180' }, { size: '192' }, { size: '512' }];

export async function GET(_: Request, { params }: { params: Promise<{ size: string }> }) {
  const size = Number((await params).size);
  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#000' }}>
      <LogoMark size={Math.round(size * 0.62)} />
    </div>,
    { width: size, height: size },
  );
}
