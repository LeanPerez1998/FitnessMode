import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { CONTACT_SOURCES, CURRENCIES, LEVELS, MODULES, PAYMENT_METHODS, SERVICE_KINDS, USER_FILTERS, VISIBILITIES } from '@fm/domain';
import { z } from 'zod';
import { CurrentAuth, RequirePermission, RequireRole } from './auth.guard.js';
import type { Auth } from './auth.service.js';
import { CatalogService } from './catalog.service.js';
import { ContactsService } from './contacts.service.js';
import { DashboardService } from './dashboard.service.js';
import { amount, csv, day, email, optional, page, phone, reason, search, text } from './fields.js';
import { Accepts, fail, ZodPipe } from './http.js';
import { PlansService } from './plans.service.js';
import { TeamService } from './team.service.js';
import { UsersService } from './users.service.js';

type Out<T extends z.ZodType> = z.output<T>;
const Reason = z.object({ reason });
const Note = z.object({ kind: z.enum(['NOTE', 'CALL', 'MESSAGE']), body: text(2000) });
const flag = z.enum(['1']).optional().transform((v) => v === '1');
const download = (name: string) => [['content-type', 'text/csv; charset=utf-8'], ['content-disposition', `attachment; filename="${name}"`]] as const;
const [csvType, usersFile] = download('usuarios.csv');
const [, paymentsFile] = download('pagos.csv');

// --- Inicio ---

const Range = z.object({ range: z.enum(['today', 'week', 'month']).default('today') });

@Controller('admin/dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  /** Es del equipo, y cada quien ve solo los bloques de sus módulos. */
  @Get()
  get(@Query(new ZodPipe(Range)) q: Out<typeof Range>, @CurrentAuth() auth: Auth) {
    if (!auth.roles.some((r) => r === 'ADMIN' || r === 'SUPPORT')) throw fail(403, 'FORBIDDEN', 'No tenés permiso para ver esto.');
    return this.dashboard.get(auth, q.range);
  }
}

// --- Usuarios ---

const UserFilter = z.object({
  q: search, situation: z.enum(USER_FILTERS).optional(), type: z.enum(['INDIVIDUAL', 'COMPANY']).optional(), packageId: z.uuid().optional(), expiring: flag, page,
});
const Invite = z.object({ email, name: optional(120), phone });
const Profile = z.object({ name: text(120), phone });
const Status = z.object({ action: z.enum(['ENABLE', 'SUSPEND', 'DISABLE']), reason });
const ids = z.array(z.uuid()).min(1, 'Elegí al menos una persona').max(200, 'Hasta 200 personas por vez');
const Bulk = z.object({ action: z.enum(['ENABLE', 'SUSPEND']), ids, reason });
const Credits = z.object({
  serviceId: z.uuid('Elegí un servicio'), reason,
  delta: z.number('Escribí una cantidad').int('Escribí un número entero').min(-999).max(999).refine((n) => n !== 0, 'Escribí una cantidad distinta de cero'),
});
const BulkCredits = Credits.extend({ ids });
const Courtesy = z.object({ packageId: z.uuid('Elegí un paquete'), endsOn: day, reason, replace: z.boolean().default(false) });
const Extend = z.object({ endsOn: day, reason });

@Controller('admin/users')
export class UsersController {
  constructor(private readonly users: UsersService, private readonly plans: PlansService) {}

  @RequirePermission('USERS', 'VIEW') @Get()
  list(@Query(new ZodPipe(UserFilter)) q: Out<typeof UserFilter>) {
    return this.users.list(q);
  }

  @RequirePermission('USERS', 'VIEW') @Get('export.csv') @Header(...csvType) @Header(...usersFile)
  export(@Query(new ZodPipe(UserFilter)) q: Out<typeof UserFilter>, @CurrentAuth() auth: Auth) {
    return this.users.exportCsv(q, auth.userId);
  }

  @RequirePermission('USERS', 'EDIT') @Post() @Accepts(Invite)
  invite(@Body(new ZodPipe(Invite)) body: Out<typeof Invite>, @CurrentAuth() auth: Auth) {
    return this.users.invite(body, auth.userId);
  }

  @RequirePermission('USERS', 'EDIT') @Post('import') @HttpCode(200) @Accepts(csv)
  import(@Body(new ZodPipe(csv)) body: Out<typeof csv>, @CurrentAuth() auth: Auth) {
    return this.users.importCsv(body.csv, auth.userId);
  }

  @RequirePermission('USERS', 'EDIT') @Post('bulk') @HttpCode(200) @Accepts(Bulk)
  bulk(@Body(new ZodPipe(Bulk)) body: Out<typeof Bulk>, @CurrentAuth() auth: Auth) {
    return this.users.bulk(body, auth.userId);
  }

  @RequirePermission('USERS', 'APPROVE') @Post('bulk-credits') @HttpCode(200) @Accepts(BulkCredits)
  bulkCredits(@Body(new ZodPipe(BulkCredits)) body: Out<typeof BulkCredits>, @CurrentAuth() auth: Auth) {
    return this.users.bulk({ action: 'CREDITS', ...body }, auth.userId);
  }

  @RequirePermission('USERS', 'VIEW') @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.get(id);
  }

  @RequirePermission('USERS', 'EDIT') @Patch(':id') @HttpCode(204) @Accepts(Profile)
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Profile)) body: Out<typeof Profile>, @CurrentAuth() auth: Auth) {
    return this.users.update(id, body, auth.userId);
  }

  @RequirePermission('USERS', 'EDIT') @Post(':id/status') @HttpCode(204) @Accepts(Status)
  status(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Status)) body: Out<typeof Status>, @CurrentAuth() auth: Auth) {
    return this.users.setStatus(id, body.action, body.reason, auth.userId);
  }

  @RequirePermission('USERS', 'EDIT') @Post(':id/resend') @HttpCode(200)
  resend(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.resendInvite(id);
  }

  @RequirePermission('USERS', 'EDIT') @Post(':id/notes') @HttpCode(204) @Accepts(Note)
  note(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Note)) body: Out<typeof Note>, @CurrentAuth() auth: Auth) {
    return this.users.addNote(id, body.kind, body.body, auth.userId);
  }

  // Dar acceso sin cobrar equivale a regalar dinero: pide el nivel más alto.
  @RequirePermission('USERS', 'APPROVE') @Post(':id/plans') @HttpCode(204) @Accepts(Courtesy)
  courtesy(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Courtesy)) body: Out<typeof Courtesy>, @CurrentAuth() auth: Auth) {
    return this.plans.courtesy(id, body, auth.userId);
  }

  @RequirePermission('USERS', 'APPROVE') @Post(':id/credits') @HttpCode(204) @Accepts(Credits)
  credits(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Credits)) body: Out<typeof Credits>, @CurrentAuth() auth: Auth) {
    return this.plans.adjustCredits(id, body, auth.userId);
  }

  @RequirePermission('USERS', 'APPROVE') @Post(':id/plans/:planId/extend') @HttpCode(204) @Accepts(Extend)
  extend(@Param('id', ParseUUIDPipe) id: string, @Param('planId', ParseUUIDPipe) planId: string, @Body(new ZodPipe(Extend)) body: Out<typeof Extend>, @CurrentAuth() auth: Auth) {
    return this.plans.extend(id, planId, body.endsOn, body.reason, auth.userId);
  }

  @RequirePermission('USERS', 'APPROVE') @Post(':id/plans/:planId/cancel') @HttpCode(204) @Accepts(Reason)
  cancel(@Param('id', ParseUUIDPipe) id: string, @Param('planId', ParseUUIDPipe) planId: string, @Body(new ZodPipe(Reason)) body: Out<typeof Reason>, @CurrentAuth() auth: Auth) {
    return this.plans.cancel(id, planId, body.reason, auth.userId);
  }
}

// --- Pagos ---

const PaymentFilter = z.object({
  q: search, userId: z.uuid().optional(), packageId: z.uuid().optional(), status: z.enum(['APPROVED', 'VOIDED']).optional(),
  method: z.enum(PAYMENT_METHODS).optional(), currency: z.enum(CURRENCIES).optional(), from: day.optional(), to: day.optional(), page,
});
const Payment = z.object({
  id: z.uuid(), userId: z.uuid('Elegí a la persona'), packageId: z.uuid('Elegí un paquete'), amount, currency: z.enum(CURRENCIES), method: z.enum(PAYMENT_METHODS),
  paidOn: day, reference: optional(), replace: z.boolean().default(false),
});

@Controller('admin/payments')
export class PaymentsController {
  constructor(private readonly plans: PlansService) {}

  @RequirePermission('PAYMENTS', 'VIEW') @Get()
  list(@Query(new ZodPipe(PaymentFilter)) q: Out<typeof PaymentFilter>) {
    return this.plans.payments(q);
  }

  @RequirePermission('PAYMENTS', 'VIEW') @Get('export.csv') @Header(...csvType) @Header(...paymentsFile)
  export(@Query(new ZodPipe(PaymentFilter)) q: Out<typeof PaymentFilter>, @CurrentAuth() auth: Auth) {
    return this.plans.paymentsCsv(q, auth.userId);
  }

  @RequirePermission('PAYMENTS', 'EDIT') @Post() @HttpCode(204) @Accepts(Payment)
  create(@Body(new ZodPipe(Payment)) body: Out<typeof Payment>, @CurrentAuth() auth: Auth) {
    return this.plans.pay(body, auth.userId);
  }

  @RequirePermission('PAYMENTS', 'APPROVE') @Post(':id/void') @HttpCode(204) @Accepts(Reason)
  void(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Reason)) body: Out<typeof Reason>, @CurrentAuth() auth: Auth) {
    return this.plans.voidPayment(id, body.reason, auth.userId);
  }
}

// --- Servicios y paquetes ---

const positive = (max: number) => z.number('Escribí un número').int('Escribí un número entero').min(1, 'Como mínimo, 1').max(max, `Hasta ${max}`);
const Service = z.object({
  name: text(120), description: optional(1000), kind: z.enum(SERVICE_KINDS), discipline: optional(80),
  durationMin: positive(600).nullable().default(null), capacity: positive(1000).nullable().default(null), active: z.boolean(),
}).superRefine((s, ctx) => {
  if (s.kind !== 'ON_DEMAND' && s.durationMin === null) ctx.addIssue({ code: 'custom', path: ['durationMin'], message: 'Indicá cuántos minutos dura' });
  if (s.kind === 'GROUP_LIVE' && s.capacity === null) ctx.addIssue({ code: 'custom', path: ['capacity'], message: 'Indicá cuántas personas entran' });
});
const packageShape = {
  name: text(120), description: optional(1000), base: z.boolean(), validityDays: positive(730), visibility: z.enum(VISIBILITIES), companyId: z.uuid().nullable().default(null),
  featured: z.boolean(), active: z.boolean(),
  items: z.array(z.object({ serviceId: z.uuid(), quantity: positive(999).nullable() })).min(1, 'Elegí al menos un servicio').max(30),
};
const checkPackage = (p: { base: boolean; visibility: string; companyId: string | null }, ctx: z.RefinementCtx) => {
  if ((p.visibility === 'COMPANY') !== (p.companyId !== null)) ctx.addIssue({ code: 'custom', path: ['companyId'], message: 'Elegí la empresa' });
  if (p.visibility === 'COMPANY' && p.base) ctx.addIssue({ code: 'custom', path: ['base'], message: 'Un paquete exclusivo de empresa se suma al plan que ella ya paga' });
};
const UpdatePackage = z.object(packageShape).superRefine(checkPackage);
const NewPackage = z.object({ ...packageShape, prices: z.object({ UYU: amount.optional(), USD: amount.optional() }) }).superRefine((p, ctx) => {
  checkPackage(p, ctx);
  if (p.visibility === 'PUBLIC' && !p.prices.UYU && !p.prices.USD) ctx.addIssue({ code: 'custom', path: ['prices.UYU'], message: 'Un paquete público necesita al menos un precio' });
});
const Price = z.object({ currency: z.enum(CURRENCIES), amount, validFrom: day });
const Order = z.object({ ids: z.array(z.uuid()).min(1).max(500) });

@Controller('admin/catalog')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @RequirePermission('CATALOG', 'VIEW') @Get('services')
  services() {
    return this.catalog.services();
  }

  @RequirePermission('CATALOG', 'EDIT') @Post('services') @Accepts(Service)
  createService(@Body(new ZodPipe(Service)) body: Out<typeof Service>, @CurrentAuth() auth: Auth) {
    return this.catalog.saveService(null, body, auth.userId);
  }

  @RequirePermission('CATALOG', 'EDIT') @Put('services/:id') @Accepts(Service)
  updateService(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Service)) body: Out<typeof Service>, @CurrentAuth() auth: Auth) {
    return this.catalog.saveService(id, body, auth.userId);
  }

  @RequirePermission('CATALOG', 'VIEW') @Get('packages')
  packages() {
    return this.catalog.packages();
  }

  @RequirePermission('CATALOG', 'EDIT') @Post('packages') @Accepts(NewPackage)
  createPackage(@Body(new ZodPipe(NewPackage)) body: Out<typeof NewPackage>, @CurrentAuth() auth: Auth) {
    return this.catalog.savePackage(null, body, auth.userId);
  }

  @RequirePermission('CATALOG', 'EDIT') @Put('packages/order') @HttpCode(204) @Accepts(Order)
  reorder(@Body(new ZodPipe(Order)) body: Out<typeof Order>, @CurrentAuth() auth: Auth) {
    return this.catalog.reorder(body.ids, auth.userId);
  }

  @RequirePermission('CATALOG', 'EDIT') @Put('packages/:id') @Accepts(UpdatePackage)
  updatePackage(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(UpdatePackage)) body: Out<typeof UpdatePackage>, @CurrentAuth() auth: Auth) {
    return this.catalog.savePackage(id, body, auth.userId);
  }

  @RequirePermission('CATALOG', 'EDIT') @Post('packages/:id/prices') @HttpCode(204) @Accepts(Price)
  price(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Price)) body: Out<typeof Price>, @CurrentAuth() auth: Auth) {
    return this.catalog.setPrice(id, body, auth.userId);
  }
}

// --- Contactos ---

const ContactFilter = z.object({ q: search, source: z.enum(CONTACT_SOURCES).optional(), companies: flag });
const Contact = z.object({
  name: text(120), email: email.nullish().transform((v) => v ?? null), phone, companyName: optional(), isCompany: z.boolean().default(false),
  source: z.enum(CONTACT_SOURCES), interest: optional(), nextAction: optional(), nextActionOn: day.nullish().transform((v) => v ?? null), force: z.boolean().default(false),
});
const Stage = z.object({ stage: z.enum(['NEW', 'CONTACTED', 'CALL', 'TRIAL', 'LOST']), reason: optional(500) });

@Controller('admin/contacts')
export class ContactsController {
  constructor(private readonly contacts: ContactsService) {}

  @RequirePermission('CONTACTS', 'VIEW') @Get()
  list(@Query(new ZodPipe(ContactFilter)) q: Out<typeof ContactFilter>) {
    return this.contacts.list(q);
  }

  @RequirePermission('CONTACTS', 'EDIT') @Post() @Accepts(Contact)
  create(@Body(new ZodPipe(Contact)) { force, ...body }: Out<typeof Contact>, @CurrentAuth() auth: Auth) {
    return this.contacts.create(body, force, auth.userId);
  }

  @RequirePermission('CONTACTS', 'EDIT') @Post('import') @HttpCode(200) @Accepts(csv)
  import(@Body(new ZodPipe(csv)) body: Out<typeof csv>, @CurrentAuth() auth: Auth) {
    return this.contacts.importCsv(body.csv, auth.userId);
  }

  @RequirePermission('CONTACTS', 'VIEW') @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.contacts.get(id);
  }

  @RequirePermission('CONTACTS', 'EDIT') @Put(':id') @HttpCode(204) @Accepts(Contact)
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Contact)) { force, ...body }: Out<typeof Contact>, @CurrentAuth() auth: Auth) {
    return this.contacts.update(id, body, force, auth.userId);
  }

  @RequirePermission('CONTACTS', 'EDIT') @Post(':id/stage') @HttpCode(204) @Accepts(Stage)
  stage(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Stage)) body: Out<typeof Stage>, @CurrentAuth() auth: Auth) {
    return this.contacts.move(id, body.stage, body.reason, auth.userId);
  }

  @RequirePermission('CONTACTS', 'EDIT') @Post(':id/notes') @HttpCode(204) @Accepts(Note)
  note(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Note)) body: Out<typeof Note>, @CurrentAuth() auth: Auth) {
    return this.contacts.addNote(id, body.kind, body.body, auth.userId);
  }

  // Convertir crea un usuario: no alcanza con poder editar contactos.
  @RequirePermission('USERS', 'EDIT') @Post(':id/convert') @HttpCode(200)
  convert(@Param('id', ParseUUIDPipe) id: string, @CurrentAuth() auth: Auth) {
    return this.contacts.convert(id, auth.userId);
  }
}

// --- Equipo ---

const role = z.enum(['ADMIN', 'SUPPORT']);
const Member = z.object({ email, role });
const ChangeRole = z.object({ role, reason });
const Levels = z.partialRecord(z.enum(MODULES), z.enum(LEVELS));

@Controller('admin/team')
@RequireRole('ADMIN')
export class TeamController {
  constructor(private readonly team: TeamService) {}

  @Get()
  get() {
    return this.team.get();
  }

  @Post() @HttpCode(200) @Accepts(Member)
  invite(@Body(new ZodPipe(Member)) body: Out<typeof Member>, @CurrentAuth() auth: Auth) {
    return this.team.invite(body.email, body.role, auth.userId);
  }

  @Put('permissions') @HttpCode(204) @Accepts(Levels)
  permissions(@Body(new ZodPipe(Levels)) body: Out<typeof Levels>, @CurrentAuth() auth: Auth) {
    return this.team.setSupport(body, auth.userId);
  }

  @Put(':id/role') @HttpCode(204) @Accepts(ChangeRole)
  role(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(ChangeRole)) body: Out<typeof ChangeRole>, @CurrentAuth() auth: Auth) {
    return this.team.setRole(id, body.role, body.reason, auth.userId);
  }

  @Delete(':id') @HttpCode(204) @Accepts(Reason)
  remove(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Reason)) body: Out<typeof Reason>, @CurrentAuth() auth: Auth) {
    return this.team.setRole(id, null, body.reason, auth.userId);
  }

  @Post(':id/reset-2fa') @HttpCode(204) @Accepts(Reason)
  resetMfa(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Reason)) body: Out<typeof Reason>, @CurrentAuth() auth: Auth) {
    return this.team.resetMfa(id, body.reason, auth.userId);
  }
}
