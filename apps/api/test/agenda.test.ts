import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from './helpers.js';

// Miércoles 16/12/2026 a las 10:00 en Montevideo (UTC-3). Los horarios de la agenda son locales.
const NOW = '2026-12-16T13:00:00Z';
const FRIDAY = '2026-12-18';
type Client = Awaited<ReturnType<TestApp['login']>>;

describe('agenda y reservas', () => {
  let t: TestApp;
  let admin: Client;
  let live: string;
  let personal: string;
  let teacherId: string;
  let teacher: Client;
  let eight: string;
  let unlimited: string;

  const service = async (name: string, kind: string, durationMin: number, capacity: number | null) =>
    (await admin.post('/api/admin/catalog/services').send({ name, kind, durationMin, capacity, active: true }).expect(201)).body.id as string;
  const pack = async (name: string, items: { serviceId: string; quantity: number | null }[], base = true) =>
    (await admin.post('/api/admin/catalog/packages').send({ name, base, validityDays: 30, visibility: 'PUBLIC', items, prices: { UYU: '100' }, featured: false, active: true }).expect(201)).body.id as string;
  const addTeacher = async (email: string, services: string[], disciplines: string[] = []) => {
    const { body } = await admin.post('/api/admin/teachers').send({ email, name: email.split('@')[0], disciplines, serviceIds: services }).expect(201);
    await t.activate(email);
    return { id: body.id as string, c: await t.login(email) };
  };
  const courtesy = async (userId: string, packageId: string, extra: object = {}) =>
    admin.post(`/api/admin/users/${userId}/plans`).send({ packageId, endsOn: '2027-01-15', reason: 'Prueba', ...extra }).expect(204);
  const student = async (email: string, packageId?: string) => {
    const { id } = await t.user(email, 'STUDENT');
    if (packageId) await courtesy(id, packageId);
    return { id, c: await t.login(email) };
  };
  const event = (extra: object = {}) => ({ kind: 'CLASS', serviceId: live, hostId: teacherId, day: FRIDAY, time: '19:00', minutes: 45, capacity: 2, ...extra });
  const newClass = async (extra: object = {}) => (await admin.post('/api/admin/agenda').send(event(extra)).expect(201)).body.id as string;
  const balance = async (c: Client) => (await c.get('/api/auth/me').expect(200)).body.plans[0]?.items.find((i: { serviceId: string }) => i.serviceId === live)?.balance;
  const status = async (c: Client, id: string) => (await c.get('/api/agenda/mine').expect(200)).body.find((b: { eventId: string }) => b.eventId === id)?.status;
  const detail = async (id: string) => (await admin.get(`/api/admin/agenda/${id}`).expect(200)).body;

  beforeAll(async () => { t = await startApp(); });
  afterAll(async () => { await t.app.close(); });
  beforeEach(async () => {
    await t.reset();
    t.at(NOW);
    await t.db.setting.update({ where: { id: 1 }, data: { cancelHours: 4, autoConfirmRequests: false } });
    admin = (await t.staff('leandro@fm.test', 'ADMIN')).c;
    live = await service('En vivo', 'GROUP_LIVE', 45, 20);
    personal = await service('Personal', 'ONE_ON_ONE', 45, null);
    ({ id: teacherId, c: teacher } = await addTeacher('caro@fm.test', [live, personal]));
    eight = await pack('Ocho', [{ serviceId: live, quantity: 8 }, { serviceId: personal, quantity: 1 }]);
    unlimited = await pack('Ilimitado', [{ serviceId: live, quantity: null }]);
  });

  describe('cupo y créditos', () => {
    it('50 reservas a la vez en una clase de 20: 20 adentro, 30 en espera y cada crédito bien contado', async () => {
      const id = await newClass({ capacity: 20 });
      const people = [];
      for (let i = 0; i < 50; i++) people.push(await student(`a${i}@mail.test`, eight));
      const results = await Promise.all(people.map((p) => p.c.post(`/api/agenda/${id}`)));
      expect(results.map((r) => r.status)).toEqual(Array(50).fill(200));
      const inside = results.filter((r) => r.body.status === 'BOOKED').length;
      expect([inside, 50 - inside]).toEqual([20, 30]);
      for (const [i, p] of people.entries()) expect(await balance(p.c)).toBe(results[i]!.body.status === 'BOOKED' ? 7 : 8);
      expect(await detail(id)).toMatchObject({ booked: 20, waiting: 30 });
    }, 120_000);

    it('con un solo crédito, dos reservas a la vez en clases distintas: entra una', async () => {
      const one = await pack('Suelta', [{ serviceId: live, quantity: 1 }]);
      const ana = await student('ana@mail.test', one);
      const other = await addTeacher('otro@fm.test', [live]);
      const ids = [await newClass(), await newClass({ hostId: other.id, time: '21:00' })];
      const codes = (await Promise.all(ids.map((id) => ana.c.post(`/api/agenda/${id}`)))).map((r) => r.status).sort();
      expect(codes).toEqual([200, 409]);
      expect(await balance(ana.c)).toBe(0);
    });

    it('tocar dos veces reservar no gasta dos créditos', async () => {
      const ana = await student('ana@mail.test', eight);
      const id = await newClass();
      const codes = (await Promise.all([1, 2].map(() => ana.c.post(`/api/agenda/${id}`)))).map((r) => r.status).sort();
      expect(codes).toEqual([200, 409]);
      expect(await balance(ana.c)).toBe(7);
    });

    it('explica por qué no puede: sin plan, sin créditos, plan vencido para ese día y otra clase a la misma hora', async () => {
      const id = await newClass();
      const none = await student('none@mail.test');
      expect((await none.c.post(`/api/agenda/${id}`).expect(409)).body.code).toBe('NO_PLAN');
      const ana = await student('ana@mail.test', eight);
      const late = await newClass({ day: '2027-01-20' });
      expect((await ana.c.post(`/api/agenda/${late}`).expect(409)).body.code).toBe('NO_PLAN');
      await admin.post(`/api/admin/users/${ana.id}/credits`).send({ serviceId: live, delta: -8, reason: 'Prueba' }).expect(204);
      expect((await ana.c.post(`/api/agenda/${id}`).expect(409)).body.code).toBe('NO_CREDITS');
      const pablo = await student('pablo@mail.test', unlimited);
      const other = await addTeacher('otro@fm.test', [live]);
      const same = await newClass({ hostId: other.id, time: '19:30' });
      await pablo.c.post(`/api/agenda/${id}`).expect(200);
      expect((await pablo.c.post(`/api/agenda/${same}`).expect(409)).body.code).toBe('CLASH');
    });

    it('usa primero lo que no tiene límite', async () => {
      const ana = await student('ana@mail.test', unlimited);
      const extra = await pack('Extra', [{ serviceId: live, quantity: 2 }], false);
      await courtesy(ana.id, extra);
      await ana.c.post(`/api/agenda/${await newClass()}`).expect(200);
      expect(await t.db.creditMove.count({ where: { delta: -1 } })).toBe(0);
    });
  });

  describe('cancelar', () => {
    it('devuelve el crédito hasta 4 horas antes, y después no', async () => {
      const ana = await student('ana@mail.test', eight);
      const id = await newClass();
      await ana.c.post(`/api/agenda/${id}`).expect(200);
      t.at('2026-12-18T18:00:00Z'); // Justo 4 horas antes.
      expect((await ana.c.delete(`/api/agenda/${id}`).expect(200)).body).toEqual({ refunded: true });
      expect(await balance(ana.c)).toBe(8);
      await ana.c.post(`/api/agenda/${id}`).expect(200);
      t.at('2026-12-18T18:01:00Z');
      expect((await ana.c.delete(`/api/agenda/${id}`).expect(200)).body).toEqual({ refunded: false });
      expect(await balance(ana.c)).toBe(7);
    });

    it('el lugar pasa a quien espera primero y puede pagarlo; recién ahí gasta su crédito', async () => {
      const id = await newClass({ capacity: 1 });
      const [ana, beto, caro] = [await student('ana@mail.test', eight), await student('beto@mail.test', eight), await student('carla@mail.test', eight)];
      for (const p of [ana, beto, caro]) await p.c.post(`/api/agenda/${id}`).expect(200);
      await admin.post(`/api/admin/users/${beto.id}/credits`).send({ serviceId: live, delta: -8, reason: 'Prueba' }).expect(204);
      await ana.c.delete(`/api/agenda/${id}`).expect(200);
      expect([await status(beto.c, id), await status(caro.c, id)]).toEqual(['WAITING', 'BOOKED']);
      expect(await balance(caro.c)).toBe(7);
      expect(t.mailTo('carla@mail.test').subject).toContain('Tenés lugar');
    });

    it('cerca de la hora no gasta créditos solo: avisa, y el lugar es de quien lo tome', async () => {
      const id = await newClass({ capacity: 1 });
      const [ana, beto] = [await student('ana@mail.test', eight), await student('beto@mail.test', eight)];
      for (const p of [ana, beto]) await p.c.post(`/api/agenda/${id}`).expect(200);
      await beto.c.post(`/api/agenda/${id}/claim`).expect(409);
      t.at('2026-12-18T20:00:00Z');
      await ana.c.delete(`/api/agenda/${id}`).expect(200);
      expect(await status(beto.c, id)).toBe('WAITING');
      expect(t.mailTo('beto@mail.test').subject).toContain('Hay un lugar');
      await beto.c.post(`/api/agenda/${id}/claim`).expect(204);
      expect([await status(beto.c, id), await balance(beto.c)]).toEqual(['BOOKED', 7]);
    });

    it('si se cancela la clase, todos recuperan su crédito y reciben un mail', async () => {
      const id = await newClass();
      const ana = await student('ana@mail.test', eight);
      await ana.c.post(`/api/agenda/${id}`).expect(200);
      t.at('2026-12-18T21:00:00Z');
      await admin.post(`/api/admin/agenda/${id}/cancel`).send({ reason: 'Corte de luz' }).expect(204);
      expect(await balance(ana.c)).toBe(8);
      expect(t.mailTo('ana@mail.test').text).toContain('Corte de luz');
      expect((await ana.c.get('/api/agenda/mine').expect(200)).body).toEqual([]);
    });
  });

  describe('cuando cambia el acceso', () => {
    it('suspender libera sus lugares y entra quien esperaba', async () => {
      const id = await newClass({ capacity: 1 });
      const [ana, beto] = [await student('ana@mail.test', eight), await student('beto@mail.test', eight)];
      for (const p of [ana, beto]) await p.c.post(`/api/agenda/${id}`).expect(200);
      await admin.post(`/api/admin/users/${ana.id}/status`).send({ action: 'SUSPEND', reason: 'Prueba' }).expect(204);
      expect(await detail(id)).toMatchObject({ booked: 1, waiting: 0 });
      expect(await status(beto.c, id)).toBe('BOOKED');
    });

    it('cancelar el plan cancela la reserva; reemplazarlo por otro que la incluye la mantiene', async () => {
      const id = await newClass();
      const ana = await student('ana@mail.test', eight);
      await ana.c.post(`/api/agenda/${id}`).expect(200);
      await courtesy(ana.id, unlimited, { replace: true });
      expect(await status(ana.c, id)).toBe('BOOKED');
      const plan = (await ana.c.get('/api/auth/me')).body.plans[0];
      expect(plan.name).toBe('Ilimitado');
      await admin.post(`/api/admin/users/${ana.id}/plans/${plan.id}/cancel`).send({ reason: 'Prueba' }).expect(204);
      expect(await status(ana.c, id)).toBeUndefined();
    });
  });

  describe('empresas', () => {
    const member = async (company: { c: Client }, email: string) => {
      await company.c.post('/api/company/users').send({ email }).expect(201);
      await t.activate(email);
      return t.login(email);
    };

    it('cada persona reserva lo que incluye el paquete del contrato, por mes', async () => {
      const two = await pack('Dos por mes', [{ serviceId: live, quantity: 2 }]);
      const company = await t.company(admin, 5, { packageId: two });
      const ana = await member(company, 'ana@empresa.test');
      for (const day of ['2026-12-18', '2026-12-19']) await ana.post(`/api/agenda/${await newClass({ day })}`).expect(200);
      expect((await ana.post(`/api/agenda/${await newClass({ day: '2026-12-20' })}`).expect(409)).body.code).toBe('NO_CREDITS');
      await ana.post(`/api/agenda/${await newClass({ day: '2027-01-04' })}`).expect(200);
    });

    it('sin paquete elegido no reserva; al sacarla de la empresa se cancelan sus reservas', async () => {
      const company = await t.company(admin, 5);
      const ana = await member(company, 'ana@empresa.test');
      const id = await newClass();
      expect((await ana.post(`/api/agenda/${id}`).expect(409)).body.code).toBe('NO_PLAN');
      await admin.post(`/api/admin/companies/${company.id}/plan`).send({ packageId: unlimited, reason: 'Faltaba' }).expect(200);
      await ana.post(`/api/agenda/${id}`).expect(200);
      const { body } = await company.c.get('/api/company/users').expect(200);
      await company.c.delete(`/api/company/users/${body.members[0].assignmentId}`).expect(200);
      expect(await detail(id)).toMatchObject({ booked: 0 });
    });

    it('una clase exclusiva no existe para el resto', async () => {
      const company = await t.company(admin, 5, { packageId: unlimited });
      const ana = await member(company, 'ana@empresa.test');
      const id = await newClass({ companyId: company.id });
      const beto = await student('beto@mail.test', eight);
      const range = '/api/agenda?from=2026-12-16T03:00:00Z&to=2026-12-23T03:00:00Z';
      expect((await beto.c.get(range).expect(200)).body).toEqual([]);
      await beto.c.post(`/api/agenda/${id}`).expect(404);
      expect((await ana.get(range).expect(200)).body).toHaveLength(1);
    });
  });

  describe('la grilla', () => {
    it('un profesor no puede tener dos clases superpuestas, ni pidiéndolas a la vez', async () => {
      const codes = (await Promise.all(['19:00', '19:30'].map((time) => admin.post('/api/admin/agenda').send(event({ time, onConflict: 'FORCE' }))))).map((r) => r.status).sort();
      expect(codes).toEqual([201, 409]);
      await admin.post('/api/admin/agenda').send(event({ time: '20:15' })).expect(201);
    });

    it('una serie respeta la disponibilidad y puede saltear los días que no puede', async () => {
      await teacher.put('/api/teacher/availability').send({ rules: [{ weekday: 1, from: '18:00', to: '21:00' }, { weekday: 5, from: '18:00', to: '21:00' }] }).expect(204);
      await teacher.post('/api/teacher/time-off').send({ startsOn: '2026-12-25', endsOn: '2026-12-26' }).expect(200);
      const series = event({ weekdays: [1, 5], until: '2027-01-01' });
      const { body } = await admin.post('/api/admin/agenda').send(series).expect(409);
      expect(body).toMatchObject({ code: 'HOST_AWAY', message: expect.stringContaining('25/12') });
      expect((await admin.post('/api/admin/agenda').send({ ...series, onConflict: 'SKIP' }).expect(201)).body.count).toBe(4); // 18, 21, 28/12 y 1/1.
    });

    it('mover avisa, devuelve aunque falte poco y mueve las que siguen en la serie', async () => {
      const id = await newClass({ weekdays: [5], until: '2027-01-01' });
      const ana = await student('ana@mail.test', eight);
      await ana.c.post(`/api/agenda/${id}`).expect(200);
      const change = { hostId: teacherId, day: '2026-12-17', time: '20:00', minutes: 45, capacity: 2, scope: 'FOLLOWING' };
      t.at('2026-12-16T14:00:00Z');
      await admin.put(`/api/admin/agenda/${id}`).send(change).expect(204);
      const { body } = await admin.get('/api/admin/agenda?from=2026-12-16&to=2027-01-05').expect(200);
      expect(body.map((e: { startsAt: string }) => e.startsAt)).toEqual(['2026-12-17T23:00:00.000Z', '2026-12-24T23:00:00.000Z', '2026-12-31T23:00:00.000Z']);
      expect(t.mailTo('ana@mail.test').subject).toContain('Cambio de horario');
      t.at('2026-12-17T22:00:00Z');
      expect((await ana.c.delete(`/api/agenda/${id}`).expect(200)).body).toEqual({ refunded: true });
    });

    it('no baja el cupo por debajo de los anotados, y al subirlo entra quien esperaba', async () => {
      const id = await newClass({ capacity: 1 });
      const [ana, beto] = [await student('ana@mail.test', eight), await student('beto@mail.test', eight)];
      for (const p of [ana, beto]) await p.c.post(`/api/agenda/${id}`).expect(200);
      const change = { hostId: teacherId, day: FRIDAY, time: '19:00', minutes: 45 };
      await admin.put(`/api/admin/agenda/${id}`).send({ ...change, capacity: 2 }).expect(204);
      expect(await status(beto.c, id)).toBe('BOOKED');
      expect((await admin.put(`/api/admin/agenda/${id}`).send({ ...change, capacity: 1 }).expect(400)).body.fields).toHaveProperty('capacity');
    });

    it('el profesor propone, el equipo publica y recién ahí los alumnos la ven', async () => {
      const { body } = await teacher.post('/api/teacher/agenda').send(event()).expect(201);
      const ana = await student('ana@mail.test', eight);
      await ana.c.post(`/api/agenda/${body.id}`).expect(409);
      expect((await admin.get('/api/admin/dashboard').expect(200)).body.agenda.toReview).toHaveLength(1);
      await admin.post(`/api/admin/agenda/${body.id}/approve`).send({}).expect(204);
      await ana.c.post(`/api/agenda/${body.id}`).expect(200);
      await teacher.delete(`/api/teacher/agenda/${body.id}`).send({}).expect(403);
    });

    it('reemplazo: se ofrece quien puede darla y el equipo confirma', async () => {
      const id = await newClass();
      const dani = await addTeacher('dani@fm.test', [live]);
      const otro = await addTeacher('otro@fm.test', [personal]);
      expect((await teacher.post(`/api/teacher/agenda/${id}/replacement`).send({ reason: 'Estoy con gripe' }).expect(200)).body.notified).toBe(1);
      expect((await otro.c.get('/api/teacher/replacements').expect(200)).body).toEqual([]);
      await otro.c.post(`/api/teacher/replacements/${id}`).expect(404);
      await dani.c.post(`/api/teacher/replacements/${id}`).expect(204);
      expect((await detail(id)).replacement).toMatchObject({ reason: 'Estoy con gripe', offers: [{ id: dani.id }] });
      await admin.put(`/api/admin/agenda/${id}`).send({ hostId: dani.id, day: FRIDAY, time: '19:00', minutes: 45 }).expect(204);
      expect(await detail(id)).toMatchObject({ host: { id: dani.id }, replacement: null });
      expect(t.mailTo('caro@fm.test').subject).toContain('Ya no das');
    });

    it('no se puede desactivar a un profesor con clases por dar', async () => {
      const id = await newClass();
      const off = { name: 'Caro', disciplines: [], serviceIds: [live], active: false };
      expect((await admin.put(`/api/admin/teachers/${teacherId}`).send(off).expect(409)).body.code).toBe('HAS_CLASSES');
      await admin.post(`/api/admin/agenda/${id}/cancel`).send({ reason: 'Prueba' }).expect(204);
      await admin.put(`/api/admin/teachers/${teacherId}`).send(off).expect(204);
      await teacher.get('/api/teacher/agenda?from=2026-12-16&to=2026-12-20').expect(401);
    });

    it('la asistencia se toma el día de la clase', async () => {
      const id = await newClass();
      const ana = await student('ana@mail.test', eight);
      await ana.c.post(`/api/agenda/${id}`).expect(200);
      const b = (await teacher.get(`/api/teacher/agenda/${id}`).expect(200)).body.bookings[0];
      expect(b.email).toBeNull();
      await teacher.put(`/api/teacher/agenda/${id}/bookings/${b.id}/attendance`).send({ attended: true }).expect(409);
      t.at('2026-12-18T22:10:00Z');
      await teacher.put(`/api/teacher/agenda/${id}/bookings/${b.id}/attendance`).send({ attended: true }).expect(204);
      expect((await detail(id)).bookings[0].attended).toBe(true);
    });
  });

  describe('sesiones 1:1 y llamadas', () => {
    beforeEach(() => teacher.put('/api/teacher/availability').send({ rules: [{ weekday: 5, from: '09:00', to: '11:00' }] }).expect(204));
    const slots = async (c: Client) => (await c.get(`/api/agenda/sessions/slots?serviceId=${personal}&teacherId=${teacherId}`).expect(200)).body as string[];

    it('dos alumnos piden el mismo horario a la vez: entra uno', async () => {
      const [ana, beto] = [await student('ana@mail.test', eight), await student('beto@mail.test', eight)];
      const free = await slots(ana.c);
      expect(free[0]).toBe('2026-12-18T12:00:00.000Z');
      expect(free).toHaveLength(4); // Dos por viernes, dos viernes.
      const ask = (c: Client) => c.post('/api/agenda/sessions').send({ serviceId: personal, teacherId, startsAt: free[0] });
      const results = await Promise.all([ask(ana.c), ask(beto.c)]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    });

    it('queda a confirmar; si nadie la confirma a tiempo, devuelve el crédito', async () => {
      const ana = await student('ana@mail.test', eight);
      const left = async () => (await ana.c.get('/api/auth/me')).body.plans[0].items.find((i: { serviceId: string }) => i.serviceId === personal).balance;
      const [startsAt] = await slots(ana.c);
      expect((await ana.c.post('/api/agenda/sessions').send({ serviceId: personal, teacherId, startsAt }).expect(200)).body).toEqual({ confirmed: false });
      expect(await left()).toBe(0);
      t.at('2026-12-18T12:30:00Z');
      expect((await ana.c.get('/api/agenda/mine').expect(200)).body).toEqual([]);
      expect(await left()).toBe(1);
    });

    it('con confirmación automática queda agendada y se puede agregar al calendario', async () => {
      await admin.put('/api/admin/settings').send({ cancelHours: 4, autoConfirmRequests: true }).expect(204);
      const ana = await student('ana@mail.test', eight);
      const [startsAt] = await slots(ana.c);
      expect((await ana.c.post('/api/agenda/sessions').send({ serviceId: personal, teacherId, startsAt }).expect(200)).body).toEqual({ confirmed: true });
      const [b] = (await ana.c.get('/api/agenda/mine')).body;
      const ics = await ana.c.get(`/api/agenda/bookings/${b.id}/calendar.ics`).expect(200);
      expect(ics.text).toContain('DTSTART:20261218T120000Z');
    });

    it('una llamada con un contacto deja el resultado en su ficha y lo mueve de etapa', async () => {
      const { body: c } = await admin.post('/api/admin/contacts').send({ name: 'Romina', email: 'romina@mail.test', source: 'WEB' }).expect(201);
      const leandro = await t.db.user.findUniqueOrThrow({ where: { email: 'leandro@fm.test' } });
      const { body } = await admin.post('/api/admin/agenda').send({ kind: 'CALL', title: 'Presentación', contactId: c.id, hostId: leandro.id, day: '2026-12-16', time: '11:00', minutes: 15 }).expect(201);
      expect(t.mailTo('romina@mail.test').text).toContain('11:00');
      t.at('2026-12-16T14:20:00Z');
      await admin.post(`/api/admin/agenda/${body.id}/result`).send({ outcome: 'DONE', note: 'Quiere probar', stage: 'TRIAL' }).expect(204);
      const contact = (await admin.get(`/api/admin/contacts/${c.id}`).expect(200)).body;
      expect(contact.stage).toBe('TRIAL');
      expect(contact.notes[0].body).toContain('Quiere probar');
    });
  });

  it('cada rol entra solo a lo suyo', async () => {
    const ana = await student('ana@mail.test', eight);
    const id = await newClass();
    for (const c of [ana.c, teacher]) {
      await c.get('/api/admin/agenda?from=2026-12-16&to=2026-12-20').expect(403);
      await c.post(`/api/admin/agenda/${id}/cancel`).send({ reason: 'Prueba' }).expect(403);
      await c.get('/api/admin/teachers').expect(403);
      await c.get('/api/admin/settings').expect(403);
    }
    await ana.c.get('/api/teacher/profile').expect(403);
    const dani = await addTeacher('dani@fm.test', [live]);
    await dani.c.get(`/api/teacher/agenda/${id}`).expect(404);
    await dani.c.post(`/api/teacher/agenda/${id}/message`).send({ message: 'Hola' }).expect(404);
    await dani.c.post('/api/teacher/agenda').send(event()).expect(403);
    const support = (await t.staff('sofi@fm.test', 'SUPPORT')).c;
    await support.post(`/api/admin/agenda/${id}/message`).send({ message: 'Hola' }).expect(409); // Puede, pero no hay inscriptos.
    await support.post('/api/admin/teachers').send({}).expect(403);
  });
});
