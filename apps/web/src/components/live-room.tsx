'use client';
import { REACTIONS, TEACHER_IDENTITY, type LiveMessage, type LivePersonDto } from '@fm/domain';
import { ConnectionState, DisconnectReason, Track, type RemoteParticipant, type Room } from 'livekit-client';
import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { api, useApi } from '@/lib/api';
import { deviceError, isOn, micOptions, picture, roomState, setCamera, teacherOf, useRooms, type Session } from '@/lib/live';
import { useNow } from './live-link';
import { LiveAudio, LiveVideo } from './live-video';
import { Button, Field, Icon, Modal, Notice, type IconName } from './ui';

interface Line { id: number; from: string; text: string; to?: string; private?: boolean; mine?: boolean }

const Control = ({ icon, label, on, danger, badge, ...rest }: { icon: IconName; label: string; on?: boolean; danger?: boolean; badge?: number; onClick: () => void }) => (
  <button type="button" className={`ctl${danger ? ' danger' : ''}`} aria-pressed={on} aria-label={badge ? `${label}, ${badge} sin leer` : label} title={label} {...rest}><Icon name={icon} />{!!badge && <b>{badge}</b>}</button>
);

export function LiveRoom({ session: s, onExit }: { session: Session; onExit: (reason?: DisconnectReason) => void }) {
  const { entry, stage, own } = s;
  const base = `/live/${entry.id}`;
  const teacher = entry.role === 'TEACHER';
  const group = entry.kind === 'CLASS';
  const [lines, setLines] = useState<Line[]>([]);
  const [unread, setUnread] = useState(0);
  const [panel, setPanel] = useState<'chat' | 'timer'>();
  const [emojis, setEmojis] = useState<{ id: number; emoji: string; from: string }[]>([]);
  const [notice, setNotice] = useState<string>();
  const [reacting, setReacting] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [expelling, setExpelling] = useState<LivePersonDto>();
  const [to, setTo] = useState<LivePersonDto>();
  const [music, setMusic] = useState(() => stage.localParticipant.getTrackPublication(Track.Source.Microphone)?.track?.mediaStreamTrack.getSettings().noiseSuppression === false);
  const [mirror, setMirror] = useState(() => localStorage.getItem('fm-espejo') === '1');
  const seq = useRef(0);
  const people = useApi<LivePersonDto[]>(teacher ? `${base}/people` : null);
  const nameOf = (id: string) => (id === TEACHER_IDENTITY ? entry.teacher : id === entry.identity ? 'Vos' : people.data?.find((p) => p.identity === id)?.name ?? 'Alumno');

  const add = (l: Omit<Line, 'id'>) => setLines((xs) => [...xs.slice(-199), { ...l, id: ++seq.current }]);
  const cheer = (emoji: string, from: string) => {
    const id = ++seq.current;
    setEmojis((xs) => [...xs.slice(-5), { id, emoji, from }]);
    setTimeout(() => setEmojis((xs) => xs.filter((x) => x.id !== id)), 4000);
  };
  const message = (m: LiveMessage) => {
    if (m.type === 'reaction') return cheer(m.emoji, m.from);
    // Lo que manda el profesor a todos también le vuelve a él: ya lo tiene en pantalla.
    if (m.from === entry.identity) return;
    add(m);
    if (panel !== 'chat') setUnread((n) => n + 1);
  };
  useRooms(s, { message, over: onExit });

  const remotes = [...stage.remoteParticipants.values()];
  const students = remotes.filter((p) => p.identity !== TEACHER_IDENTITY);
  // Si alguien reservó después de empezar, se vuelven a pedir los nombres.
  const unknown = teacher && !!people.data && students.some((p) => !people.data!.some((x) => x.identity === p.identity));
  const { mutate: reload } = people;
  useEffect(() => { if (unknown) void reload(); }, [unknown, students.length, reload]);

  // Que no se apague la pantalla en medio de la clase.
  useEffect(() => {
    let lock: WakeLockSentinel | undefined;
    const ask = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then((l) => { lock = l; }, () => {}); };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => { document.removeEventListener('visibilitychange', ask); void lock?.release(); };
  }, []);

  const run = async (action: () => Promise<unknown>, text = (e: Error) => e.message) => {
    setNotice(undefined);
    try { await action(); return true; } catch (e) { setNotice(text(e as Error)); return false; }
  };

  const me = stage.localParticipant;
  const camOn = isOn(own.localParticipant, Track.Source.Camera);
  const micOn = isOn(me, Track.Source.Microphone);
  const sharing = isOn(me, Track.Source.ScreenShare);
  const mayTalk = teacher || !group || !!me.permissions?.canPublish;
  const handUp = !!me.attributes.hand;
  const reconnecting = [stage, s.cams].some((r) => r?.state === ConnectionState.Reconnecting || r?.state === ConnectionState.SignalReconnecting);
  const talking = students.filter((p) => p.permissions?.canPublish);

  // Al quitarle la palabra, el micrófono se apaga también en su dispositivo.
  const talked = useRef(mayTalk);
  useEffect(() => {
    if (talked.current && !mayTalk) {
      const track = me.getTrackPublication(Track.Source.Microphone)?.track;
      if (track) void me.unpublishTrack(track, true);
      setNotice('El profesor cerró tu micrófono.');
    }
    talked.current = mayTalk;
  }, [mayTalk, me]);

  const toggleCam = () => run(() => setCamera(s, !camOn), (e) => deviceError(e, 'la cámara'));
  const toggleMic = () => run(() => me.setMicrophoneEnabled(!micOn, micOptions(music)), (e) => deviceError(e, 'el micrófono'));
  const toggleMusic = () => run(async () => {
    await me.getTrackPublication(Track.Source.Microphone)?.audioTrack?.restartTrack(micOptions(!music));
    setMusic(!music);
  }, (e) => deviceError(e, 'el micrófono'));
  const share = async () => {
    setNotice(undefined);
    try {
      await me.setScreenShareEnabled(!sharing, { audio: micOptions(true), systemAudio: 'include' });
    } catch (e) {
      // Cerrar el selector sin elegir no es un error.
      if ((e as Error).name !== 'NotAllowedError') setNotice('No pudimos compartir la pantalla. Probá de nuevo.');
    }
  };
  const word = (id: string, on: boolean) => api(`${base}/people/${id}/word`, { on }, 'PUT');
  const send = (text: string) => run(async () => {
    await api(`${base}/message`, { text, to: to?.identity ?? null });
    add({ from: entry.identity, text, to: to?.name, mine: true });
  });
  const toggle = (p: 'chat' | 'timer') => { setReacting(false); setPanel(panel === p ? undefined : p); if (p === 'chat') setUnread(0); };

  const audios = remotes.flatMap((p) => [...p.audioTrackPublications.values()].flatMap((a) => (a.audioTrack ? [a.audioTrack] : [])));
  const ownVideo = picture(own.localParticipant);
  const self = <>{ownVideo ? <LiveVideo track={ownVideo} mirror label="Tu cámara" /> : <p>Cámara apagada</p>}<small>{sharing ? 'Compartiendo pantalla' : 'Vos'}</small></>;
  return (
    <div className="live">
      <header>
        <div className="live-title"><strong>{entry.title}</strong><small>{!teacher ? entry.teacher : group ? `${students.length} ${students.length === 1 ? 'alumno conectado' : 'alumnos conectados'}` : 'Sesión 1:1'}</small></div>
        <Timer room={stage} skew={s.skew} />
        <span className="live-tag"><i aria-hidden="true" />EN VIVO</span>
      </header>
      <div className="live-notes" aria-live="polite">
        {reconnecting && <Notice tone="warning">Se cortó la conexión. Estamos volviendo a conectarte…</Notice>}
        {notice && <Notice tone="warning">{notice}</Notice>}
        {!stage.canPlaybackAudio && <Button onClick={() => void stage.startAudio()}>Activar el sonido</Button>}
        {!teacher && group && mayTalk && !micOn && <div className="row live-word"><span>Tenés la palabra. Te van a escuchar todos.</span><Button onClick={toggleMic}>Prender micrófono</Button></div>}
      </div>
      <div className="live-body">
        <div className="live-main">
          {teacher && group
            ? <Grid self={self} students={students} cams={s.cams} nameOf={nameOf} onWord={(id, on) => run(() => word(id, on))} onExpel={(id) => setExpelling({ identity: id, name: nameOf(id) })}
              onWrite={(id) => { setTo({ identity: id, name: nameOf(id) }); setPanel('chat'); setUnread(0); }} />
            : <Stage who={teacher ? students[0] : teacherOf(stage)} mirror={mirror && !teacher} name={teacher ? nameOf(students[0]?.identity ?? '') : entry.teacher} teacher={teacher} />}
          {!(teacher && group && students.length > 0) && (teacher || entry.studentCameras) && <div className="live-self">{self}</div>}
          <div className="live-emojis">{emojis.map((e) => <span key={e.id}>{e.emoji}<small>{nameOf(e.from)}</small></span>)}</div>
        </div>
        {panel === 'chat' && <Chat lines={lines} nameOf={nameOf} teacher={teacher} group={group} to={to} onAll={() => setTo(undefined)} onSend={send} onClose={() => setPanel(undefined)} />}
        {panel === 'timer' && <TimerPanel running={!!roomState(stage).timer} onClose={() => setPanel(undefined)} onStart={(label, seconds) => run(() => api(`${base}/timer`, { label, seconds }, 'PUT'))} onStop={() => run(() => api(`${base}/timer`, undefined, 'DELETE'))} />}
      </div>
      <footer>
        {(teacher || entry.studentCameras) && <Control icon={camOn ? 'camera' : 'cameraOff'} label={camOn ? 'Apagar cámara' : 'Prender cámara'} on={camOn} onClick={toggleCam} />}
        {mayTalk && <Control icon={micOn ? 'mic' : 'micOff'} label={micOn ? 'Apagar micrófono' : 'Prender micrófono'} on={micOn} onClick={toggleMic} />}
        {teacher && micOn && <Control icon="music" label={music ? 'Volver a filtrar el ruido' : 'Pasar música sin filtrar'} on={music} onClick={toggleMusic} />}
        {teacher && !!navigator.mediaDevices?.getDisplayMedia && <Control icon="screen" label={sharing ? 'Dejar de compartir' : 'Compartir pantalla o música'} on={sharing} onClick={share} />}
        {teacher && <Control icon="clock" label="Temporizador" on={panel === 'timer'} onClick={() => toggle('timer')} />}
        {teacher && group && talking.length > 0 && <Control icon="muteAll" label="Silenciar a todos" onClick={() => run(() => Promise.all(talking.map((p) => word(p.identity, false))))} />}
        {!teacher && <Control icon="mirror" label="Ver al profesor como en un espejo" on={mirror} onClick={() => { localStorage.setItem('fm-espejo', mirror ? '0' : '1'); setMirror(!mirror); }} />}
        {!teacher && group && <Control icon="hand" label="Levantar la mano" on={handUp} onClick={() => run(() => api(`${base}/hand`, { up: !handUp }, 'PUT'))} />}
        {!teacher && (
          <div className="live-react">
            {reacting && <div role="group" aria-label="Reacciones">{REACTIONS.map((e) => <button key={e} type="button" aria-label={`Reaccionar ${e}`} onClick={() => { setReacting(false); void run(async () => { await api(`${base}/reaction`, { emoji: e }); cheer(e, entry.identity); }); }}>{e}</button>)}</div>}
            <Control icon="heart" label="Reaccionar" on={reacting} onClick={() => setReacting(!reacting)} />
          </div>
        )}
        <Control icon="contacts" label="Chat" on={panel === 'chat'} badge={unread} onClick={() => toggle('chat')} />
        <Control icon="hangup" label="Salir" danger onClick={() => (teacher ? setLeaving(true) : onExit(DisconnectReason.CLIENT_INITIATED))} />
      </footer>
      {audios.map((t) => <LiveAudio key={t.sid ?? t.mediaStreamID} track={t} />)}
      {leaving && (
        <Modal title={group ? 'Salir de la clase' : 'Salir de la sesión'} onClose={() => setLeaving(false)}>
          <p>{group ? 'Si la terminás, salen todos y quien no entró queda ausente. Si salís solo vos, los alumnos te esperan en la sala.' : 'Si la terminás, salen los dos.'}</p>
          <div className="actions" style={{ marginTop: 20 }}><Button kind="secondary" onClick={() => onExit(DisconnectReason.CLIENT_INITIATED)}>Salir solo yo</Button><Button kind="danger" onClick={() => { setLeaving(false); void run(() => api(`${base}/end`, {})); }}>Terminar para todos</Button></div>
        </Modal>
      )}
      {expelling && (
        <Modal title={`Sacar a ${expelling.name}`} onClose={() => setExpelling(undefined)}>
          <p>Sale en el momento y no puede volver a entrar a esta clase. No se le devuelve el crédito.</p>
          <div className="actions" style={{ marginTop: 20 }}><Button kind="text" onClick={() => setExpelling(undefined)}>Volver</Button><Button kind="danger" onClick={() => { setExpelling(undefined); void run(() => api(`${base}/people/${expelling.identity}`, undefined, 'DELETE')); }}>Sacar de la clase</Button></div>
        </Modal>
      )}
    </div>
  );
}

/** Lo que mira el alumno: el profesor entero, sin recortar. Si comparte pantalla, va grande y el profesor queda al lado. */
function Stage({ who, mirror, name, teacher }: { who?: RemoteParticipant; mirror: boolean; name: string; teacher: boolean }) {
  const cam = picture(who);
  const screen = picture(who, Track.Source.ScreenShare);
  if (!who) return <p className="live-empty">{teacher ? 'Tu alumno todavía no entró.' : 'El profesor todavía no está en la sala. Cuando entre, lo ves acá.'}</p>;
  if (!cam && !screen) return <p className="live-empty">{name}: cámara apagada</p>;
  return (
    <div className={`live-stage${screen && cam ? ' two' : ''}`}>
      {screen && <LiveVideo track={screen} label="Pantalla compartida" />}
      {cam && <LiveVideo track={cam} mirror={mirror} label={name} />}
    </div>
  );
}

/** Lo que mira el profesor, con su propia imagen al final. Solo se descargan las cámaras de la página a la vista. */
function Grid({ self, students, cams, nameOf, onWord, onExpel, onWrite }: {
  self: ReactNode; students: RemoteParticipant[]; cams: Room | null; nameOf: (id: string) => string; onWord: (id: string, on: boolean) => void; onExpel: (id: string) => void; onWrite: (id: string) => void;
}) {
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(11);
  const [open, setOpen] = useState<string>();
  useEffect(() => {
    const q = matchMedia('(max-width: 699px)');
    const set = () => setSize(q.matches ? 5 : 11);
    set();
    q.addEventListener('change', set);
    return () => q.removeEventListener('change', set);
  }, []);
  // Primero quien levantó la mano, por orden; después quien tiene la palabra; después por nombre.
  const rank = (p: RemoteParticipant) => (p.attributes.hand ? Number(p.attributes.hand) : p.permissions?.canPublish ? 1e15 : 2e15);
  const sorted = students.toSorted((a, b) => rank(a) - rank(b) || nameOf(a.identity).localeCompare(nameOf(b.identity), 'es') || a.identity.localeCompare(b.identity));
  const pages = Math.max(1, Math.ceil(sorted.length / size));
  const at = Math.min(page, pages - 1);
  const shown = sorted.slice(at * size, (at + 1) * size);
  if (!shown.length) return <p className="live-empty">Todavía no entró nadie. Los alumnos pueden entrar desde 15 minutos antes.</p>;
  return (
    <div className="live-grid-wrap">
      <ul className="live-grid" style={{ '--n': Math.ceil(Math.sqrt(shown.length + 1)) } as CSSProperties}>
        {shown.map((p) => {
          const cam = picture(cams?.remoteParticipants.get(p.identity));
          const name = nameOf(p.identity);
          const word = !!p.permissions?.canPublish;
          const act = (f: () => void) => () => { setOpen(undefined); f(); };
          return (
            <li key={p.identity} className={p.isSpeaking ? 'speaking' : undefined}>
              {cam ? <LiveVideo track={cam} label={name} /> : <p aria-hidden="true">{name.slice(0, 1).toUpperCase()}</p>}
              <button type="button" aria-expanded={open === p.identity} aria-label={`${name}${p.attributes.hand ? ', levantó la mano' : ''}. Opciones`} onClick={() => setOpen(open === p.identity ? undefined : p.identity)}>
                {p.attributes.hand && <span aria-hidden="true">✋</span>}{word && <Icon name={isOn(p, Track.Source.Microphone) ? 'mic' : 'micOff'} />}<span className="nm">{name}</span><Icon name="more" />
              </button>
              {open === p.identity && (
                <div className="live-menu">
                  <button type="button" onClick={act(() => onWord(p.identity, !word))}>{word ? 'Quitar la palabra' : 'Dar la palabra'}</button>
                  <button type="button" onClick={act(() => onWrite(p.identity))}>Escribir en privado</button>
                  <button type="button" onClick={act(() => onExpel(p.identity))}>Sacar de la clase</button>
                </div>
              )}
            </li>
          );
        })}
        <li className="me">{self}</li>
      </ul>
      {pages > 1 && (
        <div className="live-pages">
          <button type="button" className="icon-btn" aria-label="Alumnos anteriores" disabled={!at} onClick={() => setPage(at - 1)}><Icon name="back" /></button>
          <span>{at + 1} de {pages}</span>
          <button type="button" className="icon-btn" aria-label="Más alumnos" style={{ transform: 'scaleX(-1)' }} disabled={at === pages - 1} onClick={() => setPage(at + 1)}><Icon name="back" /></button>
        </div>
      )}
    </div>
  );
}

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

function Timer({ room, skew }: { room: Room; skew: number }) {
  const { timer } = roomState(room);
  const now = useNow(250);
  if (!timer) return null;
  const left = Math.ceil((Date.parse(timer.endsAt) - now - skew) / 1000);
  if (left < -5) return null;
  return <div className={`live-timer${left <= 0 ? ' done' : ''}`} role="timer">{timer.label && <small>{timer.label}</small>}<strong>{left > 0 ? mmss(left) : '¡Tiempo!'}</strong></div>;
}

const Side = ({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) => (
  <aside aria-label={title}><div className="row between"><h2>{title}</h2><button type="button" className="icon-btn" aria-label={`Cerrar ${title.toLowerCase()}`} onClick={onClose}><Icon name="close" /></button></div>{children}</aside>
);

function TimerPanel({ running, onStart, onStop, onClose }: { running: boolean; onStart: (label: string | null, seconds: number) => void; onStop: () => void; onClose: () => void }) {
  const [label, setLabel] = useState('');
  const [min, setMin] = useState('1');
  const [sec, setSec] = useState('0');
  const seconds = Number(min) * 60 + Number(sec);
  const ok = Number.isInteger(seconds) && seconds >= 5 && seconds <= 7200;
  return (
    <Side title="Temporizador" onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (ok) onStart(label.trim() || null, seconds); }}>
        <Field label="Nombre del bloque" placeholder="Opcional" maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} />
        <div className="grid2" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <Field label="Minutos" type="number" inputMode="numeric" min={0} max={120} value={min} onChange={(e) => setMin(e.target.value)} />
          <Field label="Segundos" type="number" inputMode="numeric" min={0} max={59} value={sec} onChange={(e) => setSec(e.target.value)} />
        </div>
        <Button type="submit" disabled={!ok}>{running ? 'Empezar de nuevo' : 'Empezar'}</Button>
        {running && <Button kind="secondary" onClick={onStop}>Quitar</Button>}
        <small>Lo ven todos los que están en la clase.</small>
      </form>
    </Side>
  );
}

function Chat({ lines, nameOf, teacher, group, to, onAll, onSend, onClose }: {
  lines: Line[]; nameOf: (id: string) => string; teacher: boolean; group: boolean; to?: LivePersonDto; onAll: () => void; onSend: (text: string) => Promise<boolean>; onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [text, setText] = useState('');
  useEffect(() => { box.current!.scrollTop = box.current!.scrollHeight; }, [lines]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setText('');
    // Si no salió, el texto vuelve al campo.
    if (!(await onSend(t))) setText(t);
  };
  return (
    <Side title="Chat" onClose={onClose}>
      <div className="live-lines" role="log" ref={box}>
        {!lines.length && <p className="muted">{!group ? 'Todavía no hay mensajes.' : teacher ? 'Lo que escribas lo ven todos. Lo que te escriben los alumnos lo ves solo vos.' : 'Lo que escribas lo ve solo el profesor.'}</p>}
        {lines.map((l) => <p key={l.id}><strong>{l.mine ? (l.to ? `Vos a ${l.to}` : 'Vos') : nameOf(l.from)}{l.private && ' (solo a vos)'}</strong>{l.text}</p>)}
      </div>
      {teacher && group && <small>{to ? <>En privado a {to.name}. <button type="button" className="link" onClick={onAll}>Escribir a todos</button></> : 'A todos'}</small>}
      <form className="row" style={{ flexWrap: 'nowrap' }} onSubmit={submit}>
        <input aria-label="Mensaje" placeholder="Escribí un mensaje" maxLength={500} autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="icon-btn" aria-label="Enviar" disabled={!text.trim()}><Icon name="up" /></button>
      </form>
    </Side>
  );
}
