import { ImageResponse } from 'next/og';

// Ícono provisorio, hasta que exista la marca. La M queda dentro de la zona segura de Android.
export const dynamic = 'force-static';
export const dynamicParams = false;
export const generateStaticParams = () => [{ size: '180' }, { size: '192' }, { size: '512' }];

export async function GET(_: Request, { params }: { params: Promise<{ size: string }> }) {
  const size = Number((await params).size);
  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(120deg, #4f6bff, #9b5cff 60%, #ff7a59)' }}>
      <svg width={size * 0.5} height={size * 0.5} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 19V5l7 8 7-8v14" /></svg>
    </div>,
    { width: size, height: size },
  );
}
