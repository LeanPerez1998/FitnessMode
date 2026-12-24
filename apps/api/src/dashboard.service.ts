import { Injectable } from '@nestjs/common';
import { addDays, type DashboardDto, type Module } from '@fm/domain';
import { AgendaService } from './agenda.service.js';
import { AuthService, type Auth } from './auth.service.js';
import { asDate, dateOnly } from './contract.js';
import { Db } from './db.js';
import type { Prisma } from './generated/client.js';
import { PlansService } from './plans.service.js';
import { companyCovered, expiringWhere, situationWhere, student } from './users.service.js';

@Injectable()
export class DashboardService {
  constructor(private readonly db: Db, private readonly auth: AuthService, private readonly plans: PlansService, private readonly agenda: AgendaService) {}

  async get(auth: Auth, range: 'today' | 'week' | 'month'): Promise<DashboardDto> {
    const permissions = await this.auth.permissions(auth.roles);
    const can = (m: Module) => (permissions[m] ?? 'NONE') !== 'NONE';
    const today = this.plans.today();
    const weekday = (asDate(today).getUTCDay() + 6) % 7; // La semana empieza el lunes.
    const from = range === 'today' ? today : range === 'week' ? addDays(today, -weekday) : `${today.slice(0, 7)}-01`;
    const [income, users, contacts, companies, agenda, videos] = await Promise.all([
      can('PAYMENTS') ? this.income(from) : null, can('USERS') ? this.users(today) : null,
      can('CONTACTS') ? this.contacts(today) : null, can('COMPANIES') ? this.companies(today) : null,
      can('AGENDA') ? this.agenda.dashboard({ userId: auth.userId, teacher: false }) : null,
      can('VIDEOS') ? this.db.video.count({ where: { status: 'REVIEW' } }).then((toReview) => ({ toReview })) : null,
    ]);
    return { income, users, contacts, companies, agenda, videos };
  }

  private async income(from: string) {
    const rows = await this.db.payment.groupBy({
      by: ['currency'], where: { status: 'APPROVED', paidOn: { gte: asDate(from) } }, _sum: { amount: true }, orderBy: { currency: 'asc' },
    });
    return rows.map((g) => ({ currency: g.currency, amount: g._sum.amount!.toFixed(2) }));
  }

  private async users(today: string) {
    const count = (...and: Prisma.UserWhereInput[]) => this.db.user.count({ where: { AND: [student, ...and] } });
    const active = situationWhere('ACTIVE', today);
    const [all, company, expiringSoon, pending] = await Promise.all([
      count(active), count(active, companyCovered(today)), count(expiringWhere(today)), count(situationWhere('PENDING', today)),
    ]);
    return { active: all, company, individual: all - company, expiringSoon, pending };
  }

  private async contacts(today: string) {
    const [fresh, due] = await Promise.all([
      this.db.contact.count({ where: { stage: 'NEW' } }),
      this.db.contact.findMany({ where: { nextActionOn: { lte: asDate(today) }, stage: { notIn: ['CUSTOMER', 'LOST'] } }, orderBy: { nextActionOn: 'asc' }, take: 10 }),
    ]);
    return { fresh, due: due.map((c) => ({ id: c.id, name: c.name, nextAction: c.nextAction, nextActionOn: dateOnly(c.nextActionOn!) })) };
  }

  /** Contratos que terminan en 30 días y no se renuevan solos. */
  private async companies(today: string) {
    const rows = await this.db.contract.findMany({
      where: { autoRenew: false, endsOn: { gte: asDate(today), lte: asDate(addDays(today, 30)) } }, include: { company: { select: { name: true } } }, orderBy: { endsOn: 'asc' },
    });
    return { expiring: rows.map((c) => ({ id: c.companyId, name: c.company.name, endsOn: dateOnly(c.endsOn!) })) };
  }
}
