import {
  AudioFrame, AudioSource, LocalAudioTrack, LocalVideoTrack, Room, RoomEvent, TrackKind, TrackPublishOptions, TrackSource, VideoBufferType, VideoFrame, VideoSource, dispose,
} from '@livekit/rtc-node';
import { TEACHER_IDENTITY, type LiveEntryDto } from '@fm/domain';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PASSWORD, startApp, type TestApp } from './helpers.js';

type Client = Awaited<ReturnType<TestApp['login']>>;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (what: string, ok: () => boolean) => {
  for (let i = 0; i < 100; i++) { if (ok()) return; await wait(100); }
  throw new Error(`No pasó a tiempo: ${what}`);
};

/** Una persona conectada con los permisos que le dio la API. Anota todo lo que el servidor de video le manda. */
class Peer {
  stage = new Room();
  cams: Room | null = null;
  got: { room: 'stage' | 'cams'; from: string; kind: 'video' | 'audio' }[] = [];
  data: { from: string; text?: string; emoji?: string; private?: boolean }[] = [];
  closed = 0;
  private timers: NodeJS.Timeout[] = [];

  async join(entry: LiveEntryDto) {
    this.watch(this.stage, 'stage');
    this.stage.on(RoomEvent.DataReceived, (payload) => this.data.push(JSON.parse(new TextDecoder().decode(payload))));
    await this.stage.connect(entry.url, entry.stage, { autoSubscribe: true, dynacast: false });
    if (entry.cams) {
      this.cams = new Room();
      this.watch(this.cams, 'cams');
      await this.cams.connect(entry.url, entry.cams, { autoSubscribe: true, dynacast: false });
    }
    return this;
  }
  private watch(room: Room, name: 'stage' | 'cams') {
    room.on(RoomEvent.TrackSubscribed, (track, _, p) => this.got.push({ room: name, from: p.identity, kind: track.kind === TrackKind.KIND_VIDEO ? 'video' : 'audio' }));
    room.on(RoomEvent.Disconnected, () => this.closed++);
  }
  async video(room: Room, source = TrackSource.SOURCE_CAMERA) {
    const src = new VideoSource(320, 240);
    const track = LocalVideoTrack.createVideoTrack('v', src);
    const frame = new VideoFrame(new Uint8Array(320 * 240 * 1.5).fill(128), 320, 240, VideoBufferType.I420);
    this.timers.push(setInterval(() => src.captureFrame(frame), 66));
    return room.localParticipant!.publishTrack(track, new TrackPublishOptions({ source }));
  }
  async mic(room: Room) {
    const src = new AudioSource(48_000, 1);
    this.timers.push(setInterval(() => void src.captureFrame(new AudioFrame(new Int16Array(480), 48_000, 1, 480)).catch(() => {}), 10));
    return room.localParticipant!.publishTrack(LocalAudioTrack.createAudioTrack('a', src), new TrackPublishOptions({ source: TrackSource.SOURCE_MICROPHONE }));
  }
  async leave() {
    this.timers.forEach(clearInterval);
    await Promise.all([this.stage.disconnect(), this.cams?.disconnect()]);
  }
}

// Sin el servidor de video (`pnpm livekit`) estas pruebas no dicen nada: se saltean a la vista. En CI siempre corren.
describe.skipIf(!process.env.LIVEKIT_URL && !process.env.CI)('clases en vivo', () => {
  let t: TestApp;
  let admin: Client;
  let teacher: Client;
  let live: string;
  let personal: string;
  let teacherId: string;
  let pack: string;
  let peers: Peer[] = [];

  const service = async (name: string, kind: string, capacity: number | null) =>
    (await admin.post('/api/admin/catalog/services').send({ name, kind, durationMin: 45, capacity, active: true }).expect(201)).body.id as string;
  const student = async (name: string) => {
    const { id } = await t.user(`${name}@mail.test`, 'STUDENT');
    await t.db.user.update({ where: { id }, data: { name } });
    await admin.post(`/api/admin/users/${id}/plans`).send({ packageId: pack, endsOn: '2027-01-15', reason: 'Prueba' }).expect(204);
    return { id, c: await t.login(`${name}@mail.test`) };
  };
  const newClass = async (extra: object = {}) => (await admin.post('/api/admin/agenda').send({
    kind: 'CLASS', serviceId: live, hostId: teacherId, day: '2026-12-18', time: '19:00', minutes: 45, capacity: 10, ...extra,
  }).expect(201)).body.id as string;
  const enter = async (c: Client, id: string) => (await c.post(`/api/live/${id}/enter`).expect(200)).body as LiveEntryDto;
  const join = async (c: Client, id: string) => {
    const p = new Peer();
    peers.push(p);
    return p.join(await enter(c, id));
  };
  const bookingOf = async (id: string, userId: string) => t.db.booking.findFirstOrThrow({ where: { eventId: id, userId } });
  /** Alumnos con lugar y la hora puesta en el minuto uno de la clase. */
  const started = async (...names: string[]) => {
    const id = await newClass();
    const people = [];
    for (const n of names) {
      const s = await student(n);
      await s.c.post(`/api/agenda/${id}`).expect(200);
      people.push(s);
    }
    t.at('2026-12-18T22:01:00Z');
    return { id, people };
  };

  beforeAll(async () => { t = await startApp(); });
  afterAll(async () => { await t.app.close(); await dispose(); });
  beforeEach(async () => {
    await t.reset();
    t.at('2026-12-16T15:00:00Z');
    admin = (await t.staff('leandro@fm.test', 'ADMIN')).c;
    live = await service('En vivo', 'GROUP_LIVE', 20);
    personal = await service('Personal', 'ONE_ON_ONE', null);
    teacherId = (await admin.post('/api/admin/teachers').send({ email: 'caro@fm.test', name: 'Caro', disciplines: [], serviceIds: [live, personal] }).expect(201)).body.id;
    await t.activate('caro@fm.test');
    teacher = await t.login('caro@fm.test', PASSWORD);
    pack = (await admin.post('/api/admin/catalog/packages').send({
      name: 'Ilimitado', base: true, validityDays: 30, visibility: 'PUBLIC', items: [{ serviceId: live, quantity: null }, { serviceId: personal, quantity: null }], prices: { UYU: '100' }, featured: false, active: true,
    }).expect(201)).body.id;
  });
  afterEach(async () => { await Promise.all(peers.map((p) => p.leave())); peers = []; });

  it('una clase sin cámaras de alumnos no da permiso para la sala de cámaras, y editar sin mandar las opciones las deja como estaban', async () => {
    const id = await newClass({ studentCameras: false, videoSaver: true });
    const ana = await student('ana');
    await ana.c.post(`/api/agenda/${id}`).expect(200);
    await admin.put(`/api/admin/agenda/${id}`).send({ hostId: teacherId, day: '2026-12-18', time: '19:00', minutes: 45, capacity: 12 }).expect(204);
    expect(await t.db.event.findUniqueOrThrow({ where: { id } })).toMatchObject({ capacity: 12, studentCameras: false, videoSaver: true });
    const list = (await admin.get('/api/admin/agenda?from=2026-12-18&to=2026-12-18').expect(200)).body as { id: string; studentCameras: boolean; videoSaver: boolean }[];
    expect(list.find((e) => e.id === id)).toMatchObject({ studentCameras: false, videoSaver: true });

    t.at('2026-12-18T22:01:00Z');
    expect(await enter(ana.c, id)).toMatchObject({ studentCameras: false, videoSaver: true, cams: null });
    expect(await enter(teacher, id)).toMatchObject({ videoSaver: true, cams: null });
    expect((await join(ana.c, id)).cams).toBeNull();

    // Con cámaras, como siempre.
    const other = await newClass({ time: '20:00' });
    await ana.c.post(`/api/agenda/${other}`).expect(200);
    t.at('2026-12-18T23:01:00Z');
    const entry = await enter(ana.c, other);
    expect(entry).toMatchObject({ studentCameras: true, videoSaver: false });
    expect(entry.cams).toBeTruthy();
  });

  it('en una sesión de a dos el alumno siempre puede usar la cámara', async () => {
    const { id: userId, c } = await student('dani');
    const id = (await admin.post('/api/admin/agenda').send({ kind: 'ONE_ON_ONE', serviceId: personal, hostId: teacherId, userId, day: '2026-12-18', time: '19:00', minutes: 45, studentCameras: false }).expect(201)).body.id as string;
    t.at('2026-12-18T22:01:00Z');
    expect(await enter(c, id)).toMatchObject({ studentCameras: true, cams: null });
  });

  it('el profesor ve a todos; cada alumno recibe solo al profesor, aunque intente pedir otra cámara', async () => {
    const { id, people } = await started('ana', 'beto', 'caro2');
    const profe = await join(teacher, id);
    await profe.video(profe.stage);
    await profe.mic(profe.stage);
    const students = [];
    for (const p of people) students.push(await join(p.c, id));
    for (const s of students) await s.video(s.cams!);

    await until('el profesor recibe las tres cámaras', () => profe.got.filter((g) => g.room === 'cams' && g.kind === 'video').length === 3);
    await until('todos reciben al profesor', () => students.every((s) => s.got.length >= 2));
    // Un cliente modificado que pide a la fuerza todo lo que el servidor le deja ver.
    for (const s of students) for (const room of [s.stage, s.cams!]) for (const p of room.remoteParticipants.values()) for (const pub of p.trackPublications.values()) pub.setSubscribed(true);
    await wait(2000);

    for (const s of students) {
      expect(s.got.map((g) => g.from)).toEqual([TEACHER_IDENTITY, TEACHER_IDENTITY]);
      expect(s.got.map((g) => g.room)).toEqual(['stage', 'stage']);
      // Tampoco se filtran los nombres.
      for (const room of [s.stage, s.cams!]) for (const p of room.remoteParticipants.values()) expect([p.name, p.metadata]).toEqual(['', '']);
    }
    const names = (await teacher.get(`/api/live/${id}/people`).expect(200)).body as { name: string }[];
    expect(names.map((n) => n.name)).toEqual(['ana', 'beto', 'caro2']);
    await people[0]!.c.get(`/api/live/${id}/people`).expect(403);
  }, 60_000);

  it('un alumno no puede mostrarse en el escenario; con la palabra solo publica su voz, y se corta al quitársela', async () => {
    const { id, people } = await started('ana', 'beto');
    const [ana, beto] = [await join(people[0]!.c, id), await join(people[1]!.c, id)];
    await expect(Promise.race([ana.video(ana.stage), wait(4000).then(() => { throw new Error('sin permiso'); })])).rejects.toThrow();
    const word = (on: boolean) => teacher.put(`/api/live/${id}/people/${ana.stage.localParticipant!.identity}/word`).send({ on }).expect(204);
    await people[1]!.c.put(`/api/live/${id}/people/${ana.stage.localParticipant!.identity}/word`).send({ on: true }).expect(403);
    await word(true);
    await wait(500);
    await ana.mic(ana.stage);
    await until('beto escucha a ana', () => beto.got.some((g) => g.kind === 'audio'));
    await expect(Promise.race([ana.video(ana.stage), wait(4000).then(() => { throw new Error('sin permiso'); })])).rejects.toThrow();
    expect(beto.got.filter((g) => g.kind === 'video')).toEqual([]);
    const heard = () => [...beto.stage.remoteParticipants.values()].flatMap((p) => [...p.trackPublications.values()]).length;
    await word(false);
    await until('se corta la voz', () => heard() === 0);
  }, 60_000);

  it('lo que escribe un alumno le llega solo al profesor, y una respuesta privada solo a quien va dirigida', async () => {
    const { id, people } = await started('ana', 'beto');
    const profe = await join(teacher, id);
    const [ana, beto] = [await join(people[0]!.c, id), await join(people[1]!.c, id)];
    const me = ana.stage.localParticipant!.identity;
    await people[0]!.c.post(`/api/live/${id}/message`).send({ text: 'Me duele la rodilla' }).expect(204);
    await people[0]!.c.post(`/api/live/${id}/reaction`).send({ emoji: '🔥' }).expect(204);
    await teacher.post(`/api/live/${id}/message`).send({ text: 'Bajá el ritmo', to: me }).expect(204);
    await teacher.post(`/api/live/${id}/message`).send({ text: 'Agua para todos' }).expect(204);
    await until('llegan los mensajes', () => ana.data.length === 2 && beto.data.length === 1 && profe.data.length >= 2);
    expect(beto.data.map((d) => d.text)).toEqual(['Agua para todos']);
    expect(profe.data.slice(0, 2)).toMatchObject([{ from: me, text: 'Me duele la rodilla' }, { from: me, emoji: '🔥' }]);
    await people[0]!.c.put(`/api/live/${id}/hand`).send({ up: true }).expect(204);
    await until('se ve la mano', () => !!profe.stage.remoteParticipants.get(me)?.attributes.hand);
    await teacher.put(`/api/live/${id}/timer`).send({ label: 'Sentadillas', seconds: 60 }).expect(204);
    await until('se ve el temporizador', () => !!beto.stage.metadata?.includes('Sentadillas'));
  }, 60_000);

  it('solo entra quien tiene lugar, y desde 15 minutos antes', async () => {
    const id = await newClass({ capacity: 1 });
    const [ana, beto, otro] = [await student('ana'), await student('beto'), await student('otro')];
    await ana.c.post(`/api/agenda/${id}`).expect(200);
    expect((await beto.c.post(`/api/agenda/${id}`).expect(200)).body.status).toBe('WAITING');
    expect((await ana.c.post(`/api/live/${id}/enter`).expect(409)).body.code).toBe('TOO_EARLY');
    t.at('2026-12-18T21:45:00Z');
    const entry = await enter(ana.c, id);
    expect(entry).toMatchObject({ role: 'STUDENT', teacher: 'Persona', state: 'OPEN' });
    for (const p of [beto, otro]) await p.c.post(`/api/live/${id}/enter`).expect(404);
    await admin.post(`/api/live/${id}/enter`).expect(404);
    await t.client().post(`/api/live/${id}/enter`).expect(401);
    expect((await bookingOf(id, ana.id)).attended).toBe(true);
    t.at('2026-12-18T23:15:00Z');
    expect((await ana.c.post(`/api/live/${id}/enter`).expect(409)).body.code).toBe('ENDED');
  });

  it('a quien el profesor saca no lo deja volver, ni con el permiso que ya tenía', async () => {
    const { id, people } = await started('ana', 'beto');
    const old = await enter(people[0]!.c, id);
    const [ana, beto] = [await join(people[0]!.c, id), await join(people[1]!.c, id)];
    await teacher.delete(`/api/live/${id}/people/${old.identity}`).expect(204);
    await until('sale de las dos salas', () => ana.closed === 2);
    expect(beto.closed).toBe(0);
    expect((await people[0]!.c.post(`/api/live/${id}/enter`).expect(403)).body.code).toBe('EXPELLED');
    const again = new Peer();
    peers.push(again);
    await expect(again.join(old)).rejects.toThrow();
  }, 60_000);

  it('si se suspende a alguien en plena clase, sale en el momento', async () => {
    const { id, people } = await started('ana');
    const ana = await join(people[0]!.c, id);
    await admin.post(`/api/admin/users/${people[0]!.id}/status`).send({ action: 'SUSPEND', reason: 'Prueba' }).expect((r) => { if (r.status >= 300) throw new Error(JSON.stringify(r.body)); });
    await until('sale de las dos salas', () => ana.closed === 2);
  }, 60_000);

  it('cambiar de plan en plena clase no saca a nadie; quedarse sin plan, sí', async () => {
    const { id, people } = await started('ana');
    const ana = await join(people[0]!.c, id);
    const plans = `/api/admin/users/${people[0]!.id}/plans`;
    await admin.post(plans).send({ packageId: pack, endsOn: '2027-02-15', reason: 'Renovó', replace: true }).expect(204);
    await wait(1000);
    expect(ana.closed).toBe(0);
    const plan = await t.db.plan.findFirstOrThrow({ where: { userId: people[0]!.id, endedAt: null } });
    await admin.post(`${plans}/${plan.id}/cancel`).send({ reason: 'Baja' }).expect(204);
    await until('sale de las dos salas', () => ana.closed === 2);
  }, 60_000);

  it('al terminar salen todos, los que no entraron quedan ausentes y el profesor puede reabrirla', async () => {
    const { id, people } = await started('ana', 'beto');
    const profe = await join(teacher, id);
    const ana = await join(people[0]!.c, id);
    await people[0]!.c.post(`/api/live/${id}/end`).expect(403);
    await teacher.post(`/api/live/${id}/end`).expect(204);
    await until('salen todos', () => ana.closed === 2 && profe.closed === 2);
    expect([(await bookingOf(id, people[0]!.id)).attended, (await bookingOf(id, people[1]!.id)).attended]).toEqual([true, false]);
    expect((await people[1]!.c.get(`/api/live/${id}`).expect(200)).body.state).toBe('ENDED');
    await people[1]!.c.post(`/api/live/${id}/enter`).expect(409);
    await enter(teacher, id);
    await enter(people[1]!.c, id);
  }, 60_000);

  it('en una sesión 1:1 los dos se ven y se escuchan en la misma sala', async () => {
    const ana = await student('ana');
    const id = await newClass({ kind: 'ONE_ON_ONE', serviceId: personal, userId: ana.id, capacity: null });
    t.at('2026-12-18T22:01:00Z');
    const [profe, peer] = [await join(teacher, id), await join(ana.c, id)];
    expect([profe.cams, peer.cams]).toEqual([null, null]);
    await profe.video(profe.stage);
    await peer.video(peer.stage);
    await peer.mic(peer.stage);
    await until('se ven', () => profe.got.length === 2 && peer.got.length === 1);
  }, 60_000);
});
