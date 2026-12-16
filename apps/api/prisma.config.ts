import { defineConfig } from 'prisma/config';

// Las migraciones van por conexión directa; la app puede usar el pooler de Supabase.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? '' },
});
