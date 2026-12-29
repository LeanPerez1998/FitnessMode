import type { BookingStatus, ContactSource, ContactStage, Difficulty, EventKind, EventStatus, Level, Module, NoteDto, PaymentMethod, PlanDto, Role, ServiceKind, UserFilter, UserStatus, VideoStatus, Visibility } from '@fm/domain';

export type Tone = 'success' | 'warning' | 'error' | 'info' | 'neutral';

export const SITUATION: Record<UserFilter, { label: string; plural: string; tone: Tone }> = {
  ACTIVE: { label: 'Habilitado', plural: 'Habilitados', tone: 'success' },
  PENDING: { label: 'Pendiente', plural: 'Pendientes', tone: 'warning' },
  NO_PLAN: { label: 'Sin plan', plural: 'Sin plan', tone: 'neutral' },
  EXPIRED: { label: 'Vencido', plural: 'Vencidos', tone: 'neutral' },
  SUSPENDED: { label: 'Suspendido', plural: 'Suspendidos', tone: 'error' },
  DISABLED: { label: 'Dado de baja', plural: 'Dados de baja', tone: 'error' },
};
export const USER_STATUS: Record<UserStatus, string> = {
  INVITED: 'Invitado', PENDING_VERIFICATION: 'Falta confirmar el mail', ENABLED: 'Habilitado', SUSPENDED: 'Suspendido', DISABLED: 'Dado de baja',
};
export const PLAN_STATE: Record<PlanDto['state'], { label: string; tone: Tone }> = {
  ACTIVE: { label: 'Vigente', tone: 'success' }, UPCOMING: { label: 'Próximo', tone: 'info' }, EXPIRED: { label: 'Vencido', tone: 'neutral' }, CANCELED: { label: 'Cancelado', tone: 'error' },
};
export const METHOD: Record<PaymentMethod, string> = { TRANSFER: 'Transferencia', CASH: 'Efectivo', BARTER: 'Canje' };
export const KIND: Record<ServiceKind, string> = { GROUP_LIVE: 'Clase grupal en vivo', ONE_ON_ONE: 'Videollamada 1:1', ON_DEMAND: 'Biblioteca on-demand' };
export const VISIBILITY: Record<Visibility, { label: string; tone: Tone }> = {
  PUBLIC: { label: 'Público', tone: 'success' }, HIDDEN: { label: 'Oculto', tone: 'neutral' }, COMPANY: { label: 'Empresa', tone: 'info' },
};
export const SOURCE: Record<ContactSource, string> = { INSTAGRAM: 'Instagram', WHATSAPP: 'WhatsApp', WEB: 'Web', REFERRAL: 'Referido', EVENT: 'Evento', OTHER: 'Otro' };
export const STAGE: Record<ContactStage, string> = { NEW: 'Nuevo', CONTACTED: 'Contactado', CALL: 'Llamada agendada', TRIAL: 'En prueba', CUSTOMER: 'Cliente', LOST: 'Perdido' };
export const NOTE_KIND: Record<NoteDto['kind'], string> = { NOTE: 'Nota', CALL: 'Llamada', MESSAGE: 'Mensaje' };
export const ROLE: Record<Role, string> = { ADMIN: 'Administrador', SUPPORT: 'Soporte', STUDENT: 'Alumno', COMPANY_ADMIN: 'Administrador de empresa', TEACHER: 'Profesor' };
export const MODULE: Record<Module, string> = {
  USERS: 'Usuarios', AGENDA: 'Agenda y profesores', VIDEOS: 'Videos', CONTACTS: 'Contactos', CATALOG: 'Servicios y paquetes', PAYMENTS: 'Pagos', COMPANIES: 'Empresas', SETTINGS: 'Configuración', AUDIT: 'Auditoría',
};
export const LEVEL: Record<Level, string> = { NONE: 'Sin acceso', VIEW: 'Ver', EDIT: 'Ver y editar', APPROVE: 'Todo' };
export const EVENT_KIND: Record<EventKind, string> = { CLASS: 'Clase', ONE_ON_ONE: 'Sesión 1:1', CALL: 'Llamada' };
export const EVENT_STATUS: Record<EventStatus, { label: string; tone: Tone }> = {
  REQUESTED: { label: 'Por confirmar', tone: 'warning' }, SCHEDULED: { label: 'Programada', tone: 'success' }, CANCELED: { label: 'Cancelada', tone: 'error' },
};
export const DIFFICULTY: Record<Difficulty, string> = { ALL: 'Todos los niveles', BEGINNER: 'Inicial', INTERMEDIATE: 'Intermedio', ADVANCED: 'Avanzado' };
export const BOOKING: Record<BookingStatus, { label: string; tone: Tone }> = {
  BOOKED: { label: 'Anotado', tone: 'success' }, WAITING: { label: 'En espera', tone: 'warning' }, CANCELED: { label: 'Cancelada', tone: 'neutral' },
};
export const WEEKDAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
export const VIDEO_STATUS: Record<VideoStatus, { label: string; plural: string; tone: Tone }> = {
  REVIEW: { label: 'Por revisar', plural: 'Por revisar', tone: 'warning' }, UPLOADING: { label: 'Carga sin terminar', plural: 'Sin terminar', tone: 'neutral' },
  PROCESSING: { label: 'Procesando', plural: 'Procesando', tone: 'info' }, FAILED: { label: 'No se pudo procesar', plural: 'Con error', tone: 'error' },
  DRAFT: { label: 'Borrador', plural: 'Borradores', tone: 'info' }, PUBLISHED: { label: 'Publicado', plural: 'Publicados', tone: 'success' },
  REJECTED: { label: 'Necesita cambios', plural: 'Con cambios pedidos', tone: 'error' }, ARCHIVED: { label: 'Retirado', plural: 'Retirados', tone: 'neutral' },
};
