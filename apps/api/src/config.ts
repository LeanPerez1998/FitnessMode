import { PERIOD_STRATEGIES } from '@fm/domain';
import { z } from 'zod';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('production'),
    DATABASE_URL: z.string().min(1),
    APP_SECRET: z.string().min(32),
    WEB_URL: z.url().transform((u) => u.replace(/\/$/, '')),
    PORT: z.coerce.number().default(4000),
    TIME_ZONE: z.string().default('America/Montevideo'),
    LICENSE_PERIOD: z.enum(PERIOD_STRATEGIES).default('calendar_month'),
    LICENSE_COUNT_NEVER_SIGNED_IN: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
    RESEND_API_KEY: z.string().optional(),
    MAIL_FROM: z.string().optional(),
    // Clases en vivo. Sin las tres, la app funciona igual y no ofrece entrar a la sala.
    LIVEKIT_URL: z.url().or(z.literal('')).optional(),
    LIVEKIT_API_KEY: z.string().optional(),
    LIVEKIT_API_SECRET: z.string().optional(),
    // Videos pregrabados. Sin las cuatro: en desarrollo se guardan en el disco, en producción quedan apagados.
    MUX_TOKEN_ID: z.string().optional(),
    MUX_TOKEN_SECRET: z.string().optional(),
    MUX_SIGNING_KEY: z.string().optional(),
    MUX_PRIVATE_KEY: z.string().optional(),
  });

export type Config = z.infer<typeof schema>;
export const CONFIG = Symbol('CONFIG');

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // La integración de Supabase en Vercel publica la conexión como POSTGRES_URL.
  const parsed = schema.safeParse({ ...env, DATABASE_URL: env.DATABASE_URL ?? env.POSTGRES_URL });
  if (!parsed.success) throw new Error(`Configuración inválida:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}
