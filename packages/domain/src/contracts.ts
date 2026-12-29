/** Formas de los datos que viajan entre la API y los portales. Las fechas van en ISO. */
export const ROLES = ['STUDENT', 'COMPANY_ADMIN', 'TEACHER', 'ADMIN', 'SUPPORT'] as const;
export type Role = (typeof ROLES)[number];

export const MODULES = ['USERS', 'AGENDA', 'VIDEOS', 'CONTACTS', 'CATALOG', 'PAYMENTS', 'COMPANIES', 'SETTINGS', 'AUDIT'] as const;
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
  /** La hora del negocio: en ella se cargan y se muestran las agendas del equipo. */
  timeZone: string;
  /** Las clases en vivo están activadas. */
  live: boolean;
  /** Hay dónde guardar videos pregrabados. */
  videos: boolean;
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
  /** Qué puede reservar cada persona, por mes. quantity null: sin límite. Vacío: falta elegir el paquete. */
  planItems: { name: string; quantity: number | null }[];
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
  bookings: UserBookingDto[];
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
  agenda: { today: EventDto[]; toReview: EventDto[] } | null;
  videos: { toReview: number } | null;
}

// --- Agenda ---

export const EVENT_KINDS = ['CLASS', 'ONE_ON_ONE', 'CALL'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
export const EVENT_STATUSES = ['REQUESTED', 'SCHEDULED', 'CANCELED'] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];
export const DIFFICULTIES = ['ALL', 'BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export type BookingStatus = 'BOOKED' | 'WAITING' | 'CANCELED';
/** En una serie: solo esta, o esta y las que siguen. */
export type Scope = 'ONE' | 'FOLLOWING';

interface Person { id: string; name: string }

export interface EventDto {
  id: string;
  kind: EventKind;
  status: EventStatus;
  title: string;
  description: string | null;
  discipline: string | null;
  difficulty: Difficulty;
  equipment: string | null;
  service: Person | null;
  host: Person;
  startsAt: string;
  endsAt: string;
  capacity: number;
  /** Clase en vivo: los alumnos pueden prender la cámara. */
  studentCameras: boolean;
  /** Clase en vivo: el profesor transmite en calidad baja para gastar menos datos. */
  videoSaver: boolean;
  booked: number;
  waiting: number;
  seriesId: string | null;
  company: Person | null;
  contact: Person | null;
  /** Con quién es la sesión o la llamada. */
  participant: Person | null;
  /** El profesor pidió reemplazo. offers: quienes se ofrecieron a darla. */
  replacement: { reason: string; offers: Person[] } | null;
  outcome: 'DONE' | 'NO_SHOW' | null;
  canceledReason: string | null;
}

export interface EventBookingDto {
  id: string;
  user: Person;
  /** Solo lo ve el equipo; el profesor ve el nombre. */
  email: string | null;
  status: BookingStatus;
  attended: boolean | null;
  refunded: boolean;
  createdAt: string;
}
export interface EventDetailDto extends EventDto { bookings: EventBookingDto[] }

export interface TeacherDto {
  id: string;
  email: string;
  name: string | null;
  pending: boolean;
  active: boolean;
  bio: string | null;
  disciplines: string[];
  services: ServiceDto[];
  availability: { weekday: number; from: string; to: string }[];
  timeOff: { id: string; startsOn: string; endsOn: string; note: string | null }[];
  upcoming: number;
}
/** Quien puede dar una clase o atender una llamada. */
export interface HostDto { id: string; name: string; teacher: boolean; serviceIds: string[]; disciplines: string[] }
export interface AgendaOptionsDto { hosts: HostDto[]; services: ServiceDto[]; companies: Person[] }

export interface SettingsDto {
  cancelHours: number;
  autoConfirmRequests: boolean;
}

/** Una clase como la ve el alumno. */
export interface AgendaItemDto {
  id: string;
  title: string;
  description: string | null;
  discipline: string | null;
  difficulty: Difficulty;
  equipment: string | null;
  serviceName: string;
  teacher: { name: string; bio: string | null };
  startsAt: string;
  endsAt: string;
  capacity: number;
  free: number;
  waiting: number;
  forCompany: boolean;
  mine: 'BOOKED' | 'WAITING' | null;
  /** left: lo que le queda de ese servicio. null es sin límite. */
  cover: { reason: 'OK' | 'NO_CREDITS' | 'NO_PLAN'; left: number | null };
  freeUntil: string;
}

export interface MyBookingDto {
  id: string;
  eventId: string;
  kind: EventKind;
  title: string;
  teacher: string;
  startsAt: string;
  endsAt: string;
  status: 'BOOKED' | 'WAITING' | 'REQUESTED';
  /** Lugar en la lista de espera. */
  position: number | null;
  /** Si cancela ahora, recupera el crédito. */
  refundable: boolean;
  usesCredit: boolean;
}

export interface UserBookingDto {
  id: string;
  title: string;
  startsAt: string;
  status: BookingStatus;
  attended: boolean | null;
}

export interface SessionOptionDto {
  serviceId: string;
  name: string;
  description: string | null;
  minutes: number;
  teachers: { id: string; name: string; bio: string | null }[];
}

// --- Clases en vivo ---

/** Minutos antes del inicio en que abre la sala, y después del fin en que cierra. */
export const LIVE_OPENS = 15;
export const LIVE_CLOSES = 30;
export const TEACHER_IDENTITY = 'profe';
export const REACTIONS = ['👏', '🔥', '💪', '❤️', '😅'] as const;

export interface LiveDto {
  id: string;
  title: string;
  kind: EventKind;
  teacher: string;
  role: 'TEACHER' | 'STUDENT';
  startsAt: string;
  endsAt: string;
  opensAt: string;
  /** Hora del servidor, para que el temporizador no dependa del reloj del teléfono. */
  now: string;
  state: 'EARLY' | 'OPEN' | 'ENDED';
  /** El alumno puede prender la cámara. En sesiones de a dos, siempre. */
  studentCameras: boolean;
  /** El profesor transmite en calidad baja. */
  videoSaver: boolean;
}
export interface LiveEntryDto extends LiveDto {
  url: string;
  identity: string;
  /** Permiso para la sala donde publica el profesor. */
  stage: string;
  /** Permiso para la sala de cámaras de alumnos. null en sesiones de a dos y en clases sin cámaras de alumnos. */
  cams: string | null;
}
export interface LivePersonDto { identity: string; name: string }
export type LiveMessage =
  | { type: 'chat'; from: string; text: string; private: boolean }
  | { type: 'reaction'; from: string; emoji: string };
export interface LiveRoomState { timer: { label: string | null; seconds: number; endsAt: string } | null }

// --- Videos pregrabados ---

/**
 * UPLOADING: falta que llegue el archivo. PROCESSING: el proveedor lo está convirtiendo. FAILED: no pudo. DRAFT: listo para completar. REVIEW: un profesor pidió publicarlo.
 * REJECTED: volvió al profesor con un comentario. ARCHIVED: se retiró de la biblioteca.
 */
export const VIDEO_STATUSES = ['REVIEW', 'UPLOADING', 'PROCESSING', 'FAILED', 'DRAFT', 'PUBLISHED', 'REJECTED', 'ARCHIVED'] as const;
export type VideoStatus = (typeof VIDEO_STATUSES)[number];
export const VIDEO_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'] as const;
export const VIDEO_MAX_BYTES = 10 * 1024 ** 3;
/** Desde qué parte del video se da por completado. */
export const VIDEO_DONE = 0.9;

export interface VideoDto {
  id: string;
  status: VideoStatus;
  title: string;
  description: string | null;
  discipline: string | null;
  difficulty: Difficulty;
  equipment: string | null;
  /** null: es del equipo, sin un profesor a cargo. */
  teacher: Person | null;
  /** Bibliotecas que lo incluyen: lo ve quien tenga alguna en su plan. */
  services: Person[];
  fileName: string;
  size: number;
  /** null si el navegador que lo subió no pudo leerlo. */
  seconds: number | null;
  poster: string | null;
  rejection: string | null;
  createdAt: string;
  publishedAt: string | null;
  /** Personas que lo empezaron a ver. */
  viewers: number;
}
export interface VideosPageDto { items: VideoDto[]; total: number; counts: Record<VideoStatus, number> }
export interface VideoOptionsDto { services: Person[]; teachers: Person[] }

/** A dónde mandar el archivo, desde qué byte seguir y de a cuánto. */
export interface VideoUploadDto { url: string; offset: number; chunk: number }
/** hls: es una lista de reproducción que adapta la calidad a la conexión, no un archivo. */
export interface VideoPlaybackDto { url: string; expiresAt: string; hls: boolean }

export interface LibraryItemDto {
  id: string;
  title: string;
  discipline: string | null;
  difficulty: Difficulty;
  teacher: string | null;
  seconds: number | null;
  poster: string | null;
  publishedAt: string;
  favorite: boolean;
  completed: boolean;
  /** Segundo en el que quedó. 0: sin empezar, o para verlo de nuevo. */
  position: number;
  watchedAt: string | null;
}
export interface LibraryDto {
  /** El plan incluye alguna biblioteca. */
  included: boolean;
  items: LibraryItemDto[];
  programs: LibraryProgramDto[];
}
/** Sus videos están en `items` de la biblioteca: ahí va también el avance. */
export interface LibraryProgramDto {
  id: string;
  title: string;
  description: string | null;
  difficulty: Difficulty;
  weeks: number | null;
  videos: { id: string; week: number | null }[];
}
export interface LibraryVideoDto extends LibraryItemDto { description: string | null; equipment: string | null; playback: VideoPlaybackDto }

export const PROGRAM_MAX_WEEKS = 12;
export const PROGRAM_MAX_VIDEOS = 100;
export interface ProgramVideoDto { id: string; title: string; status: VideoStatus; seconds: number | null; poster: string | null; services: Person[]; week: number | null }
/** Videos en orden. Con semanas es un programa ("Core en 4 semanas"); sin semanas, una serie. */
export interface ProgramDto {
  id: string;
  published: boolean;
  title: string;
  description: string | null;
  difficulty: Difficulty;
  weeks: number | null;
  videos: ProgramVideoDto[];
}
