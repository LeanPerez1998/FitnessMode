import type { NextConfig } from 'next';

// La API se sirve bajo el mismo dominio: las cookies de sesión son propias y no hace falta CORS.
const api = process.env.API_URL ?? 'http://localhost:4000';

export default {
  poweredByHeader: false,
  experimental: { agentUpgrade: false },
  rewrites: async () => [{ source: '/api/:path*', destination: `${api}/api/:path*` }],
  headers: async () => [{
    source: '/:path*',
    headers: [
      { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'same-origin' },
    ],
  }, {
    // El service worker se revisa siempre, para que una versión nueva no quede trabada.
    source: '/sw.js',
    headers: [{ key: 'Cache-Control', value: 'no-cache' }],
  }],
} satisfies NextConfig;
