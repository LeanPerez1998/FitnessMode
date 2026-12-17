import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { CONFIG, type Config } from './config.js';
import { PrismaClient, type Prisma } from './generated/client.js';
import { SUPABASE_ROOT_CA } from './supabase-ca.js';

export type Tx = Prisma.TransactionClient;

/**
 * Si la conexión pide TLS (sslmode en la URL, como la de Supabase), se verifica el certificado contra la
 * raíz de Supabase. El parámetro sale de la URL porque el driver le da prioridad sobre la opción ssl.
 */
export function poolConfig(url: string): { connectionString: string; ssl?: { ca: string } } {
  const u = new URL(url);
  const mode = u.searchParams.get('sslmode');
  if (!mode || mode === 'disable') return { connectionString: url };
  u.searchParams.delete('sslmode');
  return { connectionString: u.toString(), ssl: { ca: SUPABASE_ROOT_CA } };
}

@Injectable()
export class Db extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(CONFIG) config: Config) {
    super({ adapter: new PrismaPg({ ...poolConfig(config.DATABASE_URL), max: 10 }), transactionOptions: { maxWait: 10_000, timeout: 15_000 } });
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }
}

export const isUniqueViolation = (e: unknown) =>
  typeof e === 'object' && e !== null && 'code' in e && e.code === 'P2002';

/** El reloj de las reglas de licencias. Se inyecta para poder probar el cambio de mes. */
@Injectable()
export class Clock {
  now(): Date {
    return new Date();
  }
}
