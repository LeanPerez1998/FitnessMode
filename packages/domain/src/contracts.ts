/** Formas de los datos que viajan entre la API y los portales. Las fechas van en ISO. */
export const ROLES = ['STUDENT', 'COMPANY_ADMIN', 'TEACHER', 'ADMIN', 'SUPPORT'] as const;
export type Role = (typeof ROLES)[number];

export const MODULES = ['COMPANIES', 'USERS', 'PAYMENTS', 'SETTINGS', 'AUDIT'] as const;
export type Module = (typeof MODULES)[number];

/** De menor a mayor: cada nivel incluye a los anteriores (RF-121). */
export const LEVELS = ['NONE', 'VIEW', 'EDIT', 'APPROVE'] as const;
export type Level = (typeof LEVELS)[number];

export interface Me {
  id: string;
  email: string;
  name: string | null;
  roles: Role[];
  companyAdminOf: { id: string; name: string } | null;
  permissions: Partial<Record<Module, Level>>;
  /** Qué falta para terminar de entrar. */
  mfa: 'ok' | 'verify' | 'setup';
  access: { active: boolean; companyName: string | null; planName: string | null };
}

export interface SummaryDto {
  contracted: number;
  used: number;
  available: number;
  held: number;
  nextReleaseAt: string | null;
  changesUsed: number;
  changesAllowed: number;
}

export interface CompanyDto {
  id: string;
  name: string;
  taxId: string;
  country: string;
  currency: string;
  billingEmail: string;
  paymentTerms: string | null;
  planName: string;
  pricePerLicense: string | null;
  startsOn: string;
  endsOn: string | null;
  autoRenew: boolean;
  contractInForce: boolean;
  admins: { email: string; pending: boolean }[];
  summary: SummaryDto;
}

export interface MemberDto {
  assignmentId: string;
  email: string;
  name: string | null;
  status: 'INVITED' | 'ACTIVE';
  addedAt: string;
}

export interface BlockedDto {
  email: string;
  until: string;
}

export interface CompanyUsersDto {
  company: { id: string; name: string; planName: string; contractInForce: boolean };
  summary: SummaryDto;
  members: MemberDto[];
  blocked: BlockedDto[];
}

export interface ImportResultDto {
  added: string[];
  rejected: { email: string; reason: string }[];
}

export interface AuditDto {
  id: string;
  at: string;
  actor: string | null;
  action: string;
  entity: string;
  entityId: string;
  before: unknown;
  after: unknown;
  reason: string | null;
}
