'use client';
import type { LiveDto } from '@fm/domain';
import { createAudioAnalyser, createLocalAudioTrack, createLocalVideoTrack, type LocalAudioTrack, type LocalVideoTrack } from 'livekit-client';
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '@/lib/api';
import { camOptions, deviceError, micOptions } from '@/lib/live';
import { LiveVideo } from './live-video';
import { Button, Check, Notice, Select } from './ui';

/** Prueba de cámara y micrófono antes de entrar. Nada sale del dispositivo hasta tocar Entrar. */
export function PreJoin({ live, onEnter }: { live: LiveDto; onEnter: (video: LocalVideoTrack | null, audio: LocalAudioTrack | null) => Promise<void> }) {
  const teacher = live.role === 'TEACHER';
  const group = live.kind === 'CLASS';
  // En una clase grupal el alumno entra sin micrófono: lo habilita el profesor.
  const wantsMic = teacher || !group;
  const wantsCam = teacher || live.studentCameras;
  const [video, setVideo] = useState<LocalVideoTrack | null>(null);
  const [audio, setAudio] = useState<LocalAudioTrack | null>(null);
  const [music, setMusic] = useState(false);
  const [errors, setErrors] = useState<{ video?: string; audio?: string; enter?: string }>({});
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [busy, setBusy] = useState<'video' | 'audio' | 'enter'>();
  // Para soltar la cámara si la persona se va sin entrar, incluso mientras el navegador pide permiso.
  const held = useRef<{ video: LocalVideoTrack | null; audio: LocalAudioTrack | null; used: boolean; gone: boolean }>({ video: null, audio: null, used: false, gone: false });

  useEffect(() => {
    const h = held.current;
    h.gone = false;
    return () => {
      h.gone = true;
      if (!h.used) { h.video?.stop(); h.audio?.stop(); }
    };
  }, []);

  const close = (kind: 'video' | 'audio') => {
    held.current[kind]?.stop();
    held.current[kind] = null;
    if (kind === 'video') setVideo(null); else setAudio(null);
  };
  const opened = async (kind: 'video' | 'audio') => {
    setErrors((e) => ({ ...e, [kind]: undefined }));
    setDevices((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.deviceId));
  };
  const openVideo = async (deviceId?: string) => {
    setBusy('video');
    close('video');
    try {
      const t = await createLocalVideoTrack({ ...camOptions(teacher, live.videoSaver), ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'user' }) });
      if (held.current.gone) return t.stop();
      held.current.video = t;
      setVideo(t);
      await opened('video');
    } catch (e) {
      setErrors((x) => ({ ...x, video: deviceError(e, 'la cámara') }));
    } finally { setBusy(undefined); }
  };
  const openAudio = async (deviceId?: string, withMusic = music) => {
    setBusy('audio');
    close('audio');
    try {
      const t = await createLocalAudioTrack({ ...micOptions(withMusic), ...(deviceId && { deviceId: { exact: deviceId } }) });
      if (held.current.gone) return t.stop();
      held.current.audio = t;
      setAudio(t);
      await opened('audio');
    } catch (e) {
      setErrors((x) => ({ ...x, audio: deviceError(e, 'el micrófono') }));
    } finally { setBusy(undefined); }
  };
  const enter = async () => {
    setBusy('enter');
    setErrors({});
    held.current.used = true;
    try {
      await onEnter(video, audio);
    } catch (e) {
      // Si falló la conexión, la cámara ya se soltó: se vuelve a prender al reintentar.
      held.current.used = false;
      close('video');
      close('audio');
      setErrors({ enter: e instanceof ApiError ? e.message : 'No pudimos conectarte con la clase. Revisá tu internet y probá de nuevo.' });
      setBusy(undefined);
    }
  };
  if (!navigator.mediaDevices) return <Notice>Este navegador no permite clases en vivo. Probá con la última versión de Chrome, Safari, Edge o Firefox.</Notice>;

  const picker = (kind: MediaDeviceKind, label: string, track: LocalVideoTrack | LocalAudioTrack, open: (id: string) => void) => {
    const list = devices.filter((d) => d.kind === kind);
    return list.length > 1 && (
      <Select label={label} disabled={!!busy} value={track.mediaStreamTrack.getSettings().deviceId ?? ''} onChange={(e) => open(e.target.value)} options={list.map((d, i) => [d.deviceId, d.label || `${label} ${i + 1}`])} />
    );
  };
  return (
    <div className="stack">
      {errors.enter && <Notice>{errors.enter}</Notice>}
      {wantsCam && <div className="live-preview">{video ? <LiveVideo track={video} mirror label="Tu cámara" /> : <p>Cámara apagada</p>}</div>}
      {errors.video && <Notice>{errors.video}</Notice>}
      {errors.audio && <Notice>{errors.audio}</Notice>}
      {(wantsCam || wantsMic) && (
        <div className="row">
          {wantsCam && <Button kind="secondary" disabled={!!busy} onClick={() => (video ? close('video') : void openVideo())}>{video ? 'Apagar cámara' : 'Prender cámara'}</Button>}
          {wantsMic && <Button kind="secondary" disabled={!!busy} onClick={() => (audio ? close('audio') : void openAudio())}>{audio ? 'Apagar micrófono' : 'Prender micrófono'}</Button>}
        </div>
      )}
      {audio && <Level track={audio} />}
      {(video || audio) && <div className="grid2">{video && picker('videoinput', 'Cámara', video, openVideo)}{audio && picker('audioinput', 'Micrófono', audio, openAudio)}</div>}
      {teacher && audio && <Check label="Voy a poner música: no filtrar el sonido" checked={music} disabled={!!busy} onChange={(e) => { setMusic(e.target.checked); void openAudio(audio.mediaStreamTrack.getSettings().deviceId, e.target.checked); }} />}
      <p className="muted">{teacher
        ? group ? `Los alumnos te ven y te escuchan. Entre ellos no se ven.${live.studentCameras ? '' : ' En esta clase los alumnos no prenden la cámara.'}${live.videoSaver ? ' Transmitís en calidad baja para ahorrar datos.' : ''}` : 'Es una sesión de a dos.'
        : !group ? 'Es una sesión de a dos: solo el profesor te ve y te escucha.'
          : live.studentCameras ? 'Tu cámara es opcional y la ve solo el profesor, nunca los demás alumnos. Entrás sin micrófono.' : 'En esta clase no se usan las cámaras de los alumnos. Entrás sin cámara ni micrófono.'}</p>
      <Button busy={busy === 'enter'} disabled={!!busy} onClick={enter}>Entrar</Button>
    </div>
  );
}

function Level({ track }: { track: LocalAudioTrack }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const { calculateVolume, cleanup } = createAudioAnalyser(track);
    const t = setInterval(() => { if (ref.current) ref.current.style.width = `${Math.min(100, calculateVolume() * 250)}%`; }, 80);
    return () => { clearInterval(t); void cleanup(); };
  }, [track]);
  return <div className="stack" style={{ gap: 6 }}><small>Hablá: la barra se tiene que mover.</small><div className="track" role="img" aria-label="Nivel del micrófono"><i ref={ref} style={{ width: 0, transition: 'none' }} /></div></div>;
}
