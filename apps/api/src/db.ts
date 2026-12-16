import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { CONFIG, type Config } from './config.js';
import { PrismaClient, type Prisma } from './generated/client.js';

export type Tx = Prisma.TransactionClient;

@Injectable()
export class Db extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(CONFIG) config: Config) {
    super({ adapter: new PrismaPg({ connectionString: config.DATABASE_URL, max: 10 }), transactionOptions: { maxWait: 10_000, timeout: 15_000 } });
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
