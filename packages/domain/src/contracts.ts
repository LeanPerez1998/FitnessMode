/** Formas de los datos que viajan entre la API y los portales. Las fechas van en ISO. */
export const ROLES = ['STUDENT', 'COMPANY_ADMIN', 'TEACHER', 'ADMIN', 'SUPPORT'] as const;
export type Role = (typeof ROLES)[number];

export const MODULES = ['USERS', 'CONTACTS', 'CATALOG', 'PAYMENTS', 'COMPANIES', 'SETTINGS', 'AUDIT'] as const;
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
  plans: PlanDto[];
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

// --- Catálogo ---

export const SERVICE_KINDS = ['GROUP_LIVE', 'ONE_ON_ONE', 'ON_DEMAND'] as const;
export type ServiceKind = (typeof SERVICE_KINDS)[number];
export const VISIBILITIES = ['PUBLIC', 'HIDDEN', 'COMPANY'] as const;
export type Visibility = (typeof VISIBILITIES)[number];
export const CURRENCIES = ['UYU', 'USD'] as const;
export type Currency = (typeof CURRENCIES)[number];

export interface ServiceDto {
  id: string;
  name: string;
  description: string | null;
  kind: ServiceKind;
  discipline: string | null;
  durationMin: number | null;
  capacity: number | null;
  active: boolean;
}

export interface PriceDto {
  currency: Currency;
  amount: string;
  validFrom: string;
}

export interface PackageDto {
  id: string;
  name: string;
  description: string | null;
  base: boolean;
  validityDays: number;
  visibility: Visibility;
  company: { id: string; name: string } | null;
  featured: boolean;
  active: boolean;
  /** quantity null: sin límite. */
  items: { serviceId: string; name: string; kind: ServiceKind; quantity: number | null }[];
  prices: PriceDto[];
  upcomingPrices: PriceDto[];
  stats: { active: number; soldThisMonth: number; canceledThisMonth: number };
}

export type Money = { currency: Currency; amount: string };

// --- Usuarios, planes y pagos ---

export const USER_STATUSES = ['INVITED', 'PENDING_VERIFICATION', 'ENABLED', 'SUSPENDED', 'DISABLED'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/** Cómo se muestra a una persona en el listado: combina el estado de la cuenta con la vigencia del plan. */
export const USER_FILTERS = ['ACTIVE', 'PENDING', 'NO_PLAN', 'EXPIRED', 'SUSPENDED', 'DISABLED'] as const;
export type UserFilter = (typeof USER_FILTERS)[number];

export interface UserRowDto {
  id: string;
  email: string;
  name: string | null;
  status: UserStatus;
  situation: UserFilter;
  planName: string | null;
  companyName: string | null;
  endsOn: string | null;
  lastSignInAt: string | null;
}

export interface UsersPageDto {
  items: UserRowDto[];
  total: number;
  counts: Record<UserFilter, number>;
}

export interface PlanDto {
  id: string;
  name: string;
  base: boolean;
  source: 'PAYMENT' | 'COURTESY';
  state: 'ACTIVE' | 'UPCOMING' | 'EXPIRED' | 'CANCELED';
  startsOn: string;
  endsOn: string;
  /** balance null: sin límite. */
  items: { id: string; serviceId: string; name: string; balance: number | null }[];
}

export interface NoteDto {
  id: string;
  kind: 'NOTE' | 'CALL' | 'MESSAGE';
  body: string;
  at: string;
  author: string;
}

export interface UserDetailDto extends UserRowDto {
  phone: string | null;
  createdAt: string;
  /** Es parte del equipo: su acceso se maneja desde Equipo. */
  staff: boolean;
  company: { id: string; name: string; planName: string; contractInForce: boolean } | null;
  plans: PlanDto[];
  notes: NoteDto[];
  credits: { at: string; service: string; delta: number; reason: string }[];
}

export interface BulkResultDto {
  done: number;
  rejected: { email: string; reason: string }[];
}

export const PAYMENT_METHODS = ['TRANSFER', 'CASH', 'BARTER'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export interface PaymentDto {
  id: string;
  paidOn: string;
  user: { id: string; email: string; name: string | null };
  packageName: string;
  amount: string;
  currency: Currency;
  method: PaymentMethod;
  status: 'APPROVED' | 'VOIDED';
  reference: string | null;
}

export interface PaymentsPageDto {
  items: PaymentDto[];
  total: number;
  /** Solo lo aprobado, con los filtros aplicados. */
  totals: (Money & { method: PaymentMethod })[];
}

// --- Contactos ---

export const CONTACT_SOURCES = ['INSTAGRAM', 'WHATSAPP', 'WEB', 'REFERRAL', 'EVENT', 'OTHER'] as const;
export type ContactSource = (typeof CONTACT_SOURCES)[number];
export const CONTACT_STAGES = ['NEW', 'CONTACTED', 'CALL', 'TRIAL', 'CUSTOMER', 'LOST'] as const;
export type ContactStage = (typeof CONTACT_STAGES)[number];

export interface ContactDto {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  companyName: string | null;
  isCompany: boolean;
  source: ContactSource;
  interest: string | null;
  stage: ContactStage;
  nextAction: string | null;
  nextActionOn: string | null;
  createdAt: string;
  userId: string | null;
  companyId: string | null;
}
export interface ContactDetailDto extends ContactDto { notes: NoteDto[] }
export interface ContactsDto { items: ContactDto[]; total: number }
export interface ContactImportDto { added: number; rejected: { line: number; reason: string }[] }

// --- Equipo e inicio ---

export type StaffRole = 'ADMIN' | 'SUPPORT';
export interface TeamDto {
  members: { id: string; email: string; name: string | null; role: StaffRole; pending: boolean; mfa: boolean }[];
  /** Los permisos de Soporte. Administrador siempre puede todo. */
  support: Record<Module, Level>;
}

/** Cada bloque es null si quien mira no tiene permiso para ese módulo. */
export interface DashboardDto {
  income: Money[] | null;
  users: { active: number; individual: number; company: number; expiringSoon: number; pending: number } | null;
  contacts: { fresh: number; due: { id: string; name: string; nextAction: string | null; nextActionOn: string }[] } | null;
  companies: { expiring: { id: string; name: string; endsOn: string }[] } | null;
}
