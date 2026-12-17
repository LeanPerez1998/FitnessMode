import { defineConfig } from 'prisma/config';

// Las migraciones van por conexión directa; la app puede usar el pooler de Supabase.
// En Vercel, la integración de Supabase las publica como POSTGRES_URL_NON_POOLING y POSTGRES_URL.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DIRECT_URL ?? process.env.POSTGRES_URL_NON_POOLING ?? process.env.DATABASE_URL ?? '' },
});
