'use client';
import type { LibraryDto, LibraryVideoDto } from '@fm/domain';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { duration, programProgress, videoHref } from '@/components/library';
import { StudentShell } from '@/components/student';
import { VideoPlayer } from '@/components/video-player';
import { Button, Icon, Notice, Pill, Select } from '@/components/ui';
import { api, ApiError, useApi } from '@/lib/api';
import { DIFFICULTY } from '@/lib/labels';

const SPEEDS = [['0.75', '0,75×'], ['1', 'Normal'], ['1.25', '1,25×'], ['1.5', '1,5×']];
const EVERY = 10_000;

export default function VideoPage() {
  const { id } = useParams<{ id: string }>();
  const program = useSearchParams().get('programa');
  return <StudentShell><Watch key={id} id={id} program={program} /></StudentShell>;
}

function Watch({ id, program }: { id: string; program: string | null }) {
  // Sin caché: el enlace vence, y al volver a la pestaña no tiene que recargarse el video.
  const [video, setVideo] = useState<LibraryVideoDto>();
  const [error, setError] = useState<string>();
  const load = useCallback(() => api<LibraryVideoDto>(`/library/${id}`).then((v) => { setVideo(v); setError(undefined); }, (e: Error) => setError(e.message)), [id]);
  useEffect(() => { void load(); }, [load]);
  return (
    <div className="stack">
      {program ? <Link href={`/biblioteca/programa/${program}`}>Volver al programa</Link> : <Link href="/biblioteca">Volver a los videos</Link>}
      {error && <><Notice>{error}</Notice><div><Button kind="secondary" onClick={load}>Probar de nuevo</Button></div></>}
      {video && !error && <Player video={video} onBlocked={setError} next={program && <Next id={id} program={program} />} />}
    </div>
  );
}

/** Qué sigue en el programa desde el que se abrió. */
function Next({ id, program }: { id: string; program: string }) {
  const { data } = useApi<LibraryDto>('/library');
  const p = data?.programs.find((x) => x.id === program);
  if (!p) return null;
  const { videos } = programProgress(p, data!.items);
  const at = videos.findIndex((v) => v.id === id);
  if (at < 0) return null;
  const [video, next] = [videos[at]!, videos[at + 1]];
  return (
    <section className="card row between">
      <div><strong style={{ fontWeight: 600 }}>{p.title}</strong><p className="muted">{[video.week && `Semana ${video.week}`, `Video ${at + 1} de ${videos.length}`].filter(Boolean).join(' · ')}</p></div>
      {next ? <Link className="btn secondary" href={videoHref(next.id, program)}>Siguiente: {next.title}</Link> : <span>Es el último video.</span>}
    </section>
  );
}

function Player({ video: v, onBlocked, next }: { video: LibraryVideoDto; onBlocked: (reason: string) => void; next: ReactNode }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [source, setSource] = useState(v.playback);
  const [state, setState] = useState({ completed: v.completed, favorite: v.favorite });
  const [resumed, setResumed] = useState(v.position > 0);
  const [failed, setFailed] = useState<string>();
  const [broken, setBroken] = useState(false);
  const start = useRef(v.position);
  const reported = useRef(v.position);
  const renewed = useRef(0);

  const report = useCallback(async () => {
    const at = Math.floor(ref.current?.currentTime ?? start.current);
    if (at === reported.current) return;
    reported.current = at;
    try {
      const { completed } = await api<{ completed: boolean }>(`/library/${v.id}/progress`, { position: at }, 'PUT');
      setState((s) => ({ ...s, completed }));
    } catch (e) {
      // Sin conexión sigue mirando. Si perdió el acceso o lo retiraron, se corta.
      if (e instanceof ApiError && [401, 403, 404].includes(e.status)) onBlocked(e.message);
    }
  }, [v.id, onBlocked]);

  useEffect(() => {
    const el = ref.current!;
    const t = setInterval(() => { if (!el.paused) void report(); }, EVERY);
    return () => { clearInterval(t); el.pause(); };
  }, [report]);

  /** Si el enlace venció, pide otro y sigue en el mismo segundo. */
  const renew = async () => {
    if (Date.now() - renewed.current < 60_000) return setBroken(true);
    renewed.current = Date.now();
    start.current = ref.current?.currentTime || start.current;
    try { setSource((await api<LibraryVideoDto>(`/library/${v.id}`)).playback); } catch (e) { onBlocked((e as Error).message); }
  };
  const toggle = async (what: 'completed' | 'favorite') => {
    const on = !state[what];
    setFailed(undefined);
    setState((s) => ({ ...s, [what]: on }));
    try { await api(`/library/${v.id}/${what}`, { on }, 'PUT'); } catch (e) { setState((s) => ({ ...s, [what]: !on })); setFailed((e as Error).message); }
  };
  return (
    <>
      <VideoPlayer ref={ref} source={source} poster={v.poster ?? undefined} controlsList="nodownload" aria-label={v.title}
        onLoadedMetadata={(e) => { if (start.current) e.currentTarget.currentTime = start.current; }} onPlay={() => setResumed(false)} onPause={report} onEnded={report} onFail={renew} />
      {broken && <Notice>No pudimos reproducir el video en este navegador. Probá con otro, o avisanos.</Notice>}
      {failed && <Notice>{failed}</Notice>}
      {resumed && <Notice tone="info">Seguís desde {duration(v.position)}. <button type="button" className="link" onClick={() => { start.current = 0; ref.current!.currentTime = 0; setResumed(false); }}>Empezar de nuevo</button></Notice>}
      <div className="row between">
        <div><h1>{v.title}</h1><p className="muted">{[v.teacher && `Con ${v.teacher}`, v.discipline, v.seconds !== null && duration(v.seconds)].filter(Boolean).join(' · ')}</p></div>
        {state.completed && <Pill tone="success">Completado</Pill>}
      </div>
      <div className="row" style={{ alignItems: 'flex-end' }}>
        <button type="button" className="btn secondary row" style={{ gap: 8 }} aria-pressed={state.favorite} onClick={() => toggle('favorite')}><Icon name="heart" />{state.favorite ? 'Quitar de favoritos' : 'Guardar en favoritos'}</button>
        <Button kind="secondary" onClick={() => toggle('completed')}>{state.completed ? 'Marcar como no completado' : 'Marcar como completado'}</Button>
        <div style={{ width: 140 }}><Select label="Velocidad" defaultValue="1" onChange={(e) => { ref.current!.playbackRate = ref.current!.defaultPlaybackRate = Number(e.target.value); }} options={SPEEDS} /></div>
      </div>
      {next}
      <section className="card stack">
        {v.description && <p style={{ whiteSpace: 'pre-line' }}>{v.description}</p>}
        <dl className="facts"><div><dt>Nivel</dt><dd>{DIFFICULTY[v.difficulty]}</dd></div>{v.equipment && <div><dt>Qué necesitás</dt><dd>{v.equipment}</dd></div>}</dl>
      </section>
    </>
  );
}
