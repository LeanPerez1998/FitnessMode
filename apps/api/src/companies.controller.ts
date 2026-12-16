import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from './audit.js';
import { CurrentAuth, RequirePermission, RequireRole } from './auth.guard.js';
import type { Auth } from './auth.service.js';
import { CompaniesService } from './companies.service.js';
import { amount, csv as Csv, day, email, reason, text } from './fields.js';
import { Accepts, fail, ZodPipe } from './http.js';

const licenses = z.number('Indicá cuántas licencias').int().min(1, 'Como mínimo, 1 licencia').max(5000, 'Hasta 5000 licencias');

const Company = z.object({
  name: text(), taxId: text(30), country: z.string().regex(/^[A-Z]{2}$/, 'Elegí un país'), currency: z.enum(['UYU', 'USD']),
  billingEmail: email, paymentTerms: text().optional(), planName: text(), packageId: z.uuid('Elegí un paquete').optional(),
  pricePerLicense: amount.optional(),
  licenses, startsOn: day, endsOn: day.optional(), autoRenew: z.boolean(), adminEmail: email, contactId: z.uuid().optional(),
}).refine((c) => !c.endsOn || c.endsOn >= c.startsOn, { path: ['endsOn'], message: 'La fecha de fin es anterior a la de inicio' });
const Expand = z.object({ total: licenses, reason: text(500) });
const Plan = z.object({ packageId: z.uuid('Elegí un paquete'), reason });
const Email = z.object({ email });
const AuditFilter = z.object({ q: z.string().trim().max(100).optional(), entity: z.string().max(40).optional(), before: z.uuid().optional() });

@Controller('admin')
export class AdminController {
  constructor(private readonly companies: CompaniesService, private readonly audits: AuditService) {}

  @RequirePermission('COMPANIES', 'VIEW') @Get('companies')
  list() {
    return this.companies.list();
  }

  @RequirePermission('COMPANIES', 'VIEW') @Get('companies/:id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.companies.get(id);
  }

  @RequirePermission('COMPANIES', 'VIEW') @Get('companies/:id/users')
  users(@Param('id', ParseUUIDPipe) id: string) {
    return this.companies.users(id);
  }

  @RequirePermission('COMPANIES', 'EDIT') @Post('companies') @Accepts(Company)
  create(@Body(new ZodPipe(Company)) body: z.output<typeof Company>, @CurrentAuth() auth: Auth) {
    return this.companies.create(body, auth.userId);
  }

  @RequirePermission('COMPANIES', 'EDIT') @Post('companies/:id/licenses') @HttpCode(200) @Accepts(Expand)
  expand(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Expand)) body: z.output<typeof Expand>, @CurrentAuth() auth: Auth) {
    return this.companies.expand(id, body.total, body.reason, auth.userId);
  }

  @RequirePermission('COMPANIES', 'EDIT') @Post('companies/:id/plan') @HttpCode(200) @Accepts(Plan)
  setPlan(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Plan)) body: z.output<typeof Plan>, @CurrentAuth() auth: Auth) {
    return this.companies.setPlan(id, body.packageId, body.reason, auth.userId);
  }

  @RequirePermission('COMPANIES', 'EDIT') @Post('companies/:id/admins') @HttpCode(200) @Accepts(Email)
  addAdmin(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Email)) body: z.output<typeof Email>, @CurrentAuth() auth: Auth) {
    return this.companies.addAdmin(id, body.email, auth.userId);
  }

  @RequirePermission('AUDIT', 'VIEW') @Get('audit')
  audit(@Query(new ZodPipe(AuditFilter)) query: z.output<typeof AuditFilter>) {
    return this.audits.list(query);
  }
}

/** La empresa sale siempre de la sesión, nunca de la URL: nadie puede pedir los datos de otra. */
@Controller('company')
@RequireRole('COMPANY_ADMIN')
export class CompanyController {
  constructor(private readonly companies: CompaniesService) {}

  private companyId(auth: Auth): string {
    if (!auth.company) throw fail(403, 'FORBIDDEN', 'No administrás ninguna empresa.');
    return auth.company.id;
  }

  @Get('users')
  users(@CurrentAuth() auth: Auth) {
    return this.companies.users(this.companyId(auth));
  }

  @Post('users') @Accepts(Email)
  add(@Body(new ZodPipe(Email)) body: z.output<typeof Email>, @CurrentAuth() auth: Auth) {
    return this.companies.addMember(this.companyId(auth), body.email, auth.userId);
  }

  @Post('users/import') @HttpCode(200) @Accepts(Csv)
  import(@Body(new ZodPipe(Csv)) body: z.output<typeof Csv>, @CurrentAuth() auth: Auth) {
    return this.companies.importCsv(this.companyId(auth), body.csv, auth.userId);
  }

  @Delete('users/:assignmentId')
  remove(@Param('assignmentId', ParseUUIDPipe) id: string, @CurrentAuth() auth: Auth) {
    return this.companies.removeMember(this.companyId(auth), id, auth.userId);
  }

  @Post('users/:assignmentId/resend') @HttpCode(200)
  resend(@Param('assignmentId', ParseUUIDPipe) id: string, @CurrentAuth() auth: Auth) {
    return this.companies.resendInvite(this.companyId(auth), id);
  }
}
