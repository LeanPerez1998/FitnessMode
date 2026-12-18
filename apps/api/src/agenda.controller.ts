import { Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { CONTACT_STAGES, DIFFICULTIES, EVENT_KINDS, EVENT_STATUSES } from '@fm/domain';
import { z } from 'zod';
import { AgendaService, type Viewer } from './agenda.service.js';
import { CurrentAuth, RequirePermission, RequireRole } from './auth.guard.js';
import type { Auth } from './auth.service.js';
import { BookingsService } from './bookings.service.js';
import { day, email, optional, reason, text } from './fields.js';
import { Accepts, ZodPipe } from './http.js';
import { TeachersService } from './teachers.service.js';

type Out<T extends z.ZodType> = z.output<T>;
const Id = () => Param('id', ParseUUIDPipe);

const time = z.string('Elegí una hora').regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Elegí una hora');
const weekday = z.number().int().min(1).max(7);
const id = (message: string) => z.uuid(message).nullish().transform((v) => v ?? null);
const details = {
  title: optional(120), description: optional(1000), discipline: optional(60), equipment: optional(300), difficulty: z.enum(DIFFICULTIES).default('ALL'),
  studentCameras: z.boolean().optional(), videoSaver: z.boolean().optional(),
  hostId: z.uuid('Elegí quién la da'), day, time, minutes: z.number('Escribí los minutos').int().min(10, 'Desde 10 minutos').max(240, 'Hasta 240 minutos'),
  capacity: z.number('Escribí el cupo').int('Escribí un número entero').min(1, 'Como mínimo, 1 lugar').max(500, 'Hasta 500 lugares').nullish().transform((v) => v ?? null),
};
const scope = z.enum(['ONE', 'FOLLOWING']).default('ONE');
const NewEvent = z.object({
  ...details, kind: z.enum(EVENT_KINDS), serviceId: id('Elegí un servicio'), companyId: id('Elegí una empresa'), userId: id('Elegí a una persona'), contactId: id('Elegí un contacto'),
  weekdays: z.array(weekday).max(7).default([]), until: day.nullish().transform((v) => v ?? null), onConflict: z.enum(['FAIL', 'FORCE', 'SKIP']).default('FAIL'),
});
const EditEvent = z.object({ ...details, scope, onConflict: z.enum(['FAIL', 'FORCE']).default('FAIL') });
const Cancel = z.object({ reason, scope });
const Approve = z.object({ scope });
const Reason = z.object({ reason });
const Message = z.object({ message: text(1000) });
const Attendance = z.object({ attended: z.boolean().nullable() });
const Result = z.object({ outcome: z.enum(['DONE', 'NO_SHOW']), note: optional(1000), stage: z.enum(CONTACT_STAGES).exclude(['CUSTOMER']).nullish().transform((v) => v ?? null) })
  .refine((r) => r.stage !== 'LOST' || r.note, { path: ['note'], message: 'Escribí el motivo' });
const UserId = z.object({ userId: z.uuid('Elegí a una persona') });

const Filter = z.object({
  from: day, to: day, hostId: z.uuid().optional(), kind: z.enum(EVENT_KINDS).optional(), status: z.enum(EVENT_STATUSES).optional(), discipline: z.string().max(60).optional(),
});
const Period = Filter.pick({ from: true, to: true });

const availability = z.object({
  rules: z.array(z.object({ weekday, from: time, to: time.or(z.literal('24:00')) }).refine((r) => r.from < r.to, 'La hora de fin tiene que ser posterior a la de inicio')).max(50),
}).refine(({ rules }) => rules.every((a, i) => rules.every((b, j) => i === j || a.weekday !== b.weekday || a.to <= b.from || b.to <= a.from)), 'Hay dos horarios que se pisan el mismo día');
const TimeOff = z.object({ startsOn: day, endsOn: day, note: optional(200) }).refine((t) => t.endsOn >= t.startsOn, { path: ['endsOn'], message: 'Es anterior al inicio' });
const teacher = {
  name: text(120), bio: optional(1000), disciplines: z.array(text(60)).max(20), serviceIds: z.array(z.uuid()).min(1, 'Elegí al menos un servicio'), active: z.boolean().default(true),
};
const Teacher = z.object(teacher);
const NewTeacher = z.object({ ...teacher, email });
const Settings = z.object({ cancelHours: z.number('Escribí las horas').int('Escribí un número entero').min(0, 'Desde 0').max(168, 'Hasta 168 horas'), autoConfirmRequests: z.boolean() });

const staff = (auth: Auth): Viewer => ({ userId: auth.userId, teacher: false });
const asTeacher = (auth: Auth): Viewer => ({ userId: auth.userId, teacher: true });

// --- Portal ---

@Controller('admin/agenda')
export class AgendaController {
  constructor(private readonly agenda: AgendaService, private readonly bookings: BookingsService) {}

  @RequirePermission('AGENDA', 'VIEW') @Get()
  list(@Query(new ZodPipe(Filter)) q: Out<typeof Filter>, @CurrentAuth() auth: Auth) {
    return this.agenda.list(q, staff(auth));
  }

  @RequirePermission('AGENDA', 'VIEW') @Get('options')
  options() {
    return this.agenda.options();
  }

  @RequirePermission('AGENDA', 'VIEW') @Get('export.csv') @Header('content-type', 'text/csv; charset=utf-8') @Header('content-disposition', 'attachment; filename="agenda.csv"')
  export(@Query(new ZodPipe(Filter)) q: Out<typeof Filter>, @CurrentAuth() auth: Auth) {
    return this.agenda.exportCsv(q, staff(auth));
  }

  @RequirePermission('AGENDA', 'EDIT') @Post() @Accepts(NewEvent)
  create(@Body(new ZodPipe(NewEvent)) body: Out<typeof NewEvent>, @CurrentAuth() auth: Auth) {
    return this.agenda.create(body, staff(auth));
  }

  @RequirePermission('AGENDA', 'VIEW') @Get(':id')
  get(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.agenda.get(id, staff(auth));
  }

  @RequirePermission('AGENDA', 'EDIT') @Put(':id') @HttpCode(204) @Accepts(EditEvent)
  update(@Id() id: string, @Body(new ZodPipe(EditEvent)) body: Out<typeof EditEvent>, @CurrentAuth() auth: Auth) {
    return this.agenda.update(id, body, auth.userId);
  }

  @RequirePermission('AGENDA', 'EDIT') @Post(':id/cancel') @HttpCode(204) @Accepts(Cancel)
  cancel(@Id() id: string, @Body(new ZodPipe(Cancel)) body: Out<typeof Cancel>, @CurrentAuth() auth: Auth) {
    return this.agenda.cancel(id, body.reason, body.scope, staff(auth));
  }

  @RequirePermission('AGENDA', 'EDIT') @Post(':id/approve') @HttpCode(204) @Accepts(Approve)
  approve(@Id() id: string, @Body(new ZodPipe(Approve)) body: Out<typeof Approve>, @CurrentAuth() auth: Auth) {
    return this.agenda.approve(id, body.scope, auth.userId);
  }

  @RequirePermission('AGENDA', 'EDIT') @Post(':id/message') @HttpCode(200) @Accepts(Message)
  message(@Id() id: string, @Body(new ZodPipe(Message)) body: Out<typeof Message>, @CurrentAuth() auth: Auth) {
    return this.agenda.message(id, body.message, staff(auth));
  }

  @RequirePermission('AGENDA', 'EDIT') @Post(':id/result') @HttpCode(204) @Accepts(Result)
  result(@Id() id: string, @Body(new ZodPipe(Result)) body: Out<typeof Result>, @CurrentAuth() auth: Auth) {
    return this.agenda.result(id, body, staff(auth));
  }

  @RequirePermission('AGENDA', 'EDIT') @Post(':id/bookings') @HttpCode(200) @Accepts(UserId)
  book(@Id() id: string, @Body(new ZodPipe(UserId)) body: Out<typeof UserId>, @CurrentAuth() auth: Auth) {
    return this.bookings.book(body.userId, id, auth.userId);
  }

  @RequirePermission('AGENDA', 'EDIT') @Delete(':id/bookings/:bookingId') @HttpCode(204) @Accepts(Reason)
  remove(@Id() id: string, @Param('bookingId', ParseUUIDPipe) bookingId: string, @Body(new ZodPipe(Reason)) body: Out<typeof Reason>, @CurrentAuth() auth: Auth) {
    return this.bookings.remove(id, bookingId, body.reason, auth.userId);
  }

  @RequirePermission('AGENDA', 'EDIT') @Put(':id/bookings/:bookingId/attendance') @HttpCode(204) @Accepts(Attendance)
  attendance(@Id() id: string, @Param('bookingId', ParseUUIDPipe) bookingId: string, @Body(new ZodPipe(Attendance)) body: Out<typeof Attendance>, @CurrentAuth() auth: Auth) {
    return this.agenda.attendance(id, bookingId, body.attended, staff(auth));
  }
}

/** Sumar o desactivar profesores da o quita acceso a otra persona: pide el nivel más alto. */
@Controller('admin/teachers')
export class TeachersController {
  constructor(private readonly teachers: TeachersService) {}

  @RequirePermission('AGENDA', 'VIEW') @Get()
  list() {
    return this.teachers.list();
  }

  @RequirePermission('AGENDA', 'VIEW') @Get(':id')
  get(@Id() id: string) {
    return this.teachers.get(id);
  }

  @RequirePermission('AGENDA', 'APPROVE') @Post() @Accepts(NewTeacher)
  invite(@Body(new ZodPipe(NewTeacher)) body: Out<typeof NewTeacher>, @CurrentAuth() auth: Auth) {
    return this.teachers.invite(body, auth.userId);
  }

  @RequirePermission('AGENDA', 'APPROVE') @Put(':id') @HttpCode(204) @Accepts(Teacher)
  update(@Id() id: string, @Body(new ZodPipe(Teacher)) body: Out<typeof Teacher>, @CurrentAuth() auth: Auth) {
    return this.teachers.update(id, body, auth.userId);
  }

  @RequirePermission('AGENDA', 'APPROVE') @Post(':id/resend') @HttpCode(200)
  resend(@Id() id: string) {
    return this.teachers.resendInvite(id);
  }

  @RequirePermission('AGENDA', 'EDIT') @Put(':id/availability') @HttpCode(204) @Accepts(availability)
  availability(@Id() id: string, @Body(new ZodPipe(availability)) body: Out<typeof availability>) {
    return this.teachers.setAvailability(id, body.rules);
  }

  @RequirePermission('AGENDA', 'EDIT') @Post(':id/time-off') @HttpCode(200) @Accepts(TimeOff)
  addTimeOff(@Id() id: string, @Body(new ZodPipe(TimeOff)) body: Out<typeof TimeOff>) {
    return this.teachers.addTimeOff(id, body);
  }

  @RequirePermission('AGENDA', 'EDIT') @Delete(':id/time-off/:offId') @HttpCode(204)
  removeTimeOff(@Id() id: string, @Param('offId', ParseUUIDPipe) offId: string) {
    return this.teachers.removeTimeOff(id, offId);
  }
}

@Controller('admin/settings')
export class SettingsController {
  constructor(private readonly agenda: AgendaService) {}

  @RequirePermission('SETTINGS', 'VIEW') @Get()
  get() {
    return this.agenda.settings();
  }

  @RequirePermission('SETTINGS', 'EDIT') @Put() @HttpCode(204) @Accepts(Settings)
  save(@Body(new ZodPipe(Settings)) body: Out<typeof Settings>, @CurrentAuth() auth: Auth) {
    return this.agenda.saveSettings(body, auth.userId);
  }
}

// --- Profesor ---

/** El profesor sale siempre de la sesión: nadie puede pedir la agenda de otro. */
@Controller('teacher')
@RequireRole('TEACHER')
export class TeacherController {
  constructor(private readonly agenda: AgendaService, private readonly teachers: TeachersService) {}

  @Get('profile')
  profile(@CurrentAuth() auth: Auth) {
    return this.teachers.get(auth.userId);
  }

  @Put('bio') @HttpCode(204) @Accepts(z.object({ bio: optional(1000) }))
  bio(@Body(new ZodPipe(z.object({ bio: optional(1000) }))) body: { bio: string | null }, @CurrentAuth() auth: Auth) {
    return this.teachers.setBio(auth.userId, body.bio);
  }

  @Put('availability') @HttpCode(204) @Accepts(availability)
  availability(@Body(new ZodPipe(availability)) body: Out<typeof availability>, @CurrentAuth() auth: Auth) {
    return this.teachers.setAvailability(auth.userId, body.rules);
  }

  @Post('time-off') @HttpCode(200) @Accepts(TimeOff)
  addTimeOff(@Body(new ZodPipe(TimeOff)) body: Out<typeof TimeOff>, @CurrentAuth() auth: Auth) {
    return this.teachers.addTimeOff(auth.userId, body);
  }

  @Delete('time-off/:id') @HttpCode(204)
  removeTimeOff(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.teachers.removeTimeOff(auth.userId, id);
  }

  @Get('replacements')
  replacements(@CurrentAuth() auth: Auth) {
    return this.agenda.replacements(auth.userId);
  }

  @Post('replacements/:id') @HttpCode(204)
  offer(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.agenda.offer(id, auth.userId);
  }

  @Get('agenda')
  list(@Query(new ZodPipe(Period)) q: Out<typeof Period>, @CurrentAuth() auth: Auth) {
    return this.agenda.list(q, asTeacher(auth));
  }

  @Post('agenda') @Accepts(NewEvent)
  create(@Body(new ZodPipe(NewEvent)) body: Out<typeof NewEvent>, @CurrentAuth() auth: Auth) {
    return this.agenda.create(body, asTeacher(auth));
  }

  @Get('agenda/:id')
  get(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.agenda.get(id, asTeacher(auth));
  }

  @Delete('agenda/:id') @HttpCode(204) @Accepts(Approve)
  withdraw(@Id() id: string, @Body(new ZodPipe(Approve)) body: Out<typeof Approve>, @CurrentAuth() auth: Auth) {
    return this.agenda.cancel(id, 'La retiró el profesor', body.scope, asTeacher(auth));
  }

  @Post('agenda/:id/replacement') @HttpCode(200) @Accepts(Reason)
  askReplacement(@Id() id: string, @Body(new ZodPipe(Reason)) body: Out<typeof Reason>, @CurrentAuth() auth: Auth) {
    return this.agenda.askReplacement(id, body.reason, auth.userId);
  }

  @Delete('agenda/:id/replacement') @HttpCode(204)
  dropReplacement(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.agenda.dropReplacement(id, auth.userId);
  }

  @Post('agenda/:id/message') @HttpCode(200) @Accepts(Message)
  message(@Id() id: string, @Body(new ZodPipe(Message)) body: Out<typeof Message>, @CurrentAuth() auth: Auth) {
    return this.agenda.message(id, body.message, asTeacher(auth));
  }

  @Post('agenda/:id/result') @HttpCode(204) @Accepts(Result)
  result(@Id() id: string, @Body(new ZodPipe(Result)) body: Out<typeof Result>, @CurrentAuth() auth: Auth) {
    return this.agenda.result(id, body, asTeacher(auth));
  }

  @Put('agenda/:id/bookings/:bookingId/attendance') @HttpCode(204) @Accepts(Attendance)
  attendance(@Id() id: string, @Param('bookingId', ParseUUIDPipe) bookingId: string, @Body(new ZodPipe(Attendance)) body: Out<typeof Attendance>, @CurrentAuth() auth: Auth) {
    return this.agenda.attendance(id, bookingId, body.attended, asTeacher(auth));
  }
}

// --- Alumno ---

const Week = z.object({ from: z.iso.datetime(), to: z.iso.datetime() }).refine((w) => Date.parse(w.to) - Date.parse(w.from) <= 32 * 86_400_000, 'Elegí hasta un mes por vez');
const SlotQuery = z.object({ serviceId: z.uuid(), teacherId: z.uuid() });
const Session = SlotQuery.extend({ startsAt: z.iso.datetime('Elegí un horario') });

@Controller('agenda')
@RequireRole('STUDENT')
export class StudentAgendaController {
  constructor(private readonly agenda: AgendaService, private readonly bookings: BookingsService) {}

  @Get()
  list(@Query(new ZodPipe(Week)) q: Out<typeof Week>, @CurrentAuth() auth: Auth) {
    return this.bookings.agenda(auth.userId, new Date(q.from), new Date(q.to));
  }

  @Get('mine')
  mine(@CurrentAuth() auth: Auth) {
    return this.bookings.mine(auth.userId);
  }

  @Get('bookings/:id/calendar.ics') @Header('content-type', 'text/calendar; charset=utf-8') @Header('content-disposition', 'attachment; filename="clase.ics"')
  calendar(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.bookings.calendar(auth.userId, id);
  }

  @Get('sessions')
  sessions() {
    return this.agenda.sessionOptions();
  }

  @Get('sessions/slots')
  slots(@Query(new ZodPipe(SlotQuery)) q: Out<typeof SlotQuery>, @CurrentAuth() auth: Auth) {
    return this.agenda.slots(auth.userId, q.serviceId, q.teacherId);
  }

  @Post('sessions') @HttpCode(200) @Accepts(Session)
  request(@Body(new ZodPipe(Session)) body: Out<typeof Session>, @CurrentAuth() auth: Auth) {
    return this.agenda.requestSession(auth.userId, body);
  }

  @Post(':id') @HttpCode(200)
  book(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.bookings.book(auth.userId, id, auth.userId);
  }

  @Post(':id/claim') @HttpCode(204)
  claim(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.bookings.claim(auth.userId, id);
  }

  @Delete(':id')
  cancel(@Id() id: string, @CurrentAuth() auth: Auth) {
    return this.bookings.cancelMine(auth.userId, id);
  }
}
