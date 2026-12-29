'use client';
import { DIFFICULTIES, VIDEO_STATUSES, type VideoDto, type VideoOptionsDto, type VideoPlaybackDto, type VideosPageDto, type VideoStatus } from '@fm/domain';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api, query, shortDate, useApi, useCan, value } from '@/lib/api';
import { DIFFICULTY, VIDEO_STATUS } from '@/lib/labels';
import { cancelUpload, resumeUpload, retryUpload, uploadFiles, useUploads, type Area, type Job } from '@/lib/upload';
import { Thumb } from './library';
import { VideoPlayer } from './video-player';
import { Button, Check, Chips, Field, Icon, Modal, Notice, Pager, Pill, ReasonModal, Select, TextArea, useSubmit } from './ui';

const ACCEPT = 'video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm';
const megas = (bytes: number) => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toLocaleString('es-UY', { maximumFractionDigits: 1 })} GB` : `${Math.ceil(bytes / 1024 ** 2)} MB`);
/** Todavía no hay un video para ver ni publicar. */
const PENDING: VideoStatus[] = ['UPLOADING', 'PROCESSING', 'FAILED'];
const STEP: Record<Job['state'], string> = { WAITING: 'En espera', SENDING: '', RETRYING: 'Sin conexión, reintentando…', FINISHING: 'Terminando…', FAILED: 'No se pudo subir' };

/** Videos del portal. El profesor ve los suyos y los manda a revisión; el equipo ve todos y publica. */
export function Videos({ area }: { area: Area }) {
  const staff = area === 'admin';
  const can = useCan();
  const edit = !staff || can('VIDEOS', 'EDIT');
  const params = useSearchParams();
  const [status, setStatus] = useState<VideoStatus | ''>(() => VIDEO_STATUSES.find((s) => s === params.get('estado')) ?? '');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<VideoDto>();
  const { data, error, mutate } = useApi<VideosPageDto>(`/${area}/videos?${query({ status, q, page })}`);
  // Se procesa en otro lado: la lista se actualiza sola hasta que termine.
  const processing = !!data?.counts.PROCESSING;
  useEffect(() => {
    if (!processing) return;
    const t = setInterval(() => { if (!document.hidden) void mutate(); }, 5000);
    return () => clearInterval(t);
  }, [processing, mutate]);
  const { data: options } = useApi<VideoOptionsDto>(staff ? '/admin/videos/options' : null);
  const uploads = useUploads();
  const jobs = uploads.filter((j) => j.area === area);
  // Lo que se está subiendo ya aparece arriba, con su avance.
  const items = data?.items.filter((v) => !jobs.some((j) => j.id === v.id)) ?? [];
  const all = data ? Object.values(data.counts).reduce((a, b) => a + b, 0) : undefined;
  return (
    <div className="stack">
      <div className="row between"><div><h1>{staff ? 'Videos' : 'Mis videos'}</h1><p className="muted">{staff ? 'Subí clases grabadas y revisá las de los profesores antes de publicarlas.' : 'Subí tus clases grabadas y mandalas a revisión. El equipo las publica en la biblioteca.'}</p></div>{staff && <Link className="btn secondary" href="/admin/videos/programas">Programas y series</Link>}</div>
      {staff && options?.services.length === 0 && <Notice tone="warning">No hay ninguna biblioteca. Creá un servicio de tipo “Biblioteca on-demand” en Paquetes y sumalo a los planes: sin eso nadie puede ver los videos.</Notice>}
      {edit && <Drop onFiles={(files) => uploadFiles(area, files)} />}
      {jobs.length > 0 && (
        <section className="card">
          <h2>Subiendo</h2>
          <ul className="list">{jobs.map((j) => <li key={j.key}><JobRow job={j} /></li>)}</ul>
        </section>
      )}
      {error && <Notice>{error.message}</Notice>}
      {!!all && (
        <Chips label="Estado" value={status} onChange={(s) => { setStatus(s); setPage(0); }}
          options={[{ value: '' as const, label: 'Todos', count: all }, ...VIDEO_STATUSES.filter((s) => data!.counts[s] || s === status).map((s) => ({ value: s, label: VIDEO_STATUS[s].plural, count: data!.counts[s] }))]} />
      )}
      {(!!all || q) && (
        <form className="row" style={{ alignItems: 'flex-end' }} onSubmit={(e) => { e.preventDefault(); setQ(value(new FormData(e.currentTarget), 'q') ?? ''); setPage(0); }}>
          <div style={{ flex: '1 1 220px' }}><Field label={staff ? 'Buscar por título, disciplina o profesor' : 'Buscar por título o disciplina'} name="q" type="search" /></div>
          <Button type="submit" kind="secondary">Buscar</Button>
        </form>
      )}
      {data && (
        <section className="card">
          {!items.length && <p className="empty">{status || q ? 'No hay videos con ese filtro.' : jobs.length ? 'Cuando termine la carga, lo vas a ver acá.' : 'Todavía no hay videos.'}</p>}
          <ul className="list">
            {items.map((v) => (
              <li key={v.id}>
                <button type="button" className="row-btn" onClick={() => setOpen(v)}>
                  <Thumb poster={v.poster} seconds={v.seconds} />
                  <span className="grow">
                    <strong style={{ fontWeight: 600 }}>{v.title}</strong>
                    <small>{[staff && (v.teacher?.name ?? 'FitnessMode'), v.discipline, v.difficulty !== 'ALL' && DIFFICULTY[v.difficulty], shortDate(v.publishedAt ?? v.createdAt)].filter(Boolean).join(' · ')}</small>
                    {staff && !PENDING.includes(v.status) && <small>Se ve en: {v.services.map((s) => s.name).join(', ') || 'falta elegir la biblioteca'}{v.viewers > 0 && ` · Lo vieron: ${v.viewers}`}</small>}
                    {v.status === 'REJECTED' && <small className="error">{v.rejection}</small>}
                  </span>
                  <Pill tone={VIDEO_STATUS[v.status].tone}>{VIDEO_STATUS[v.status].label}</Pill>
                </button>
              </li>
            ))}
          </ul>
          <Pager page={page} size={24} total={data.total} onPage={setPage} />
        </section>
      )}
      {open && (open.status === 'UPLOADING' || open.status === 'FAILED'
        ? <Unfinished video={open} area={area} canEdit={edit} onClose={() => setOpen(undefined)} onDone={mutate} />
        : <VideoModal video={open} area={area} options={options} onClose={() => setOpen(undefined)} onDone={mutate} />)}
    </div>
  );
}

function Drop({ onFiles }: { onFiles: (files: File[]) => void }) {
  const [over, setOver] = useState(false);
  return (
    <label className={`drop ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); onFiles([...e.dataTransfer.files]); }}>
      <Icon name="upload" />
      <strong style={{ fontWeight: 600 }}>Arrastrá videos acá o elegí archivos</strong>
      <small>MP4, MOV o WebM, hasta 10 GB. La carga sigue aunque cambies de pantalla; no cierres esta ventana.</small>
      <input type="file" accept={ACCEPT} multiple onChange={(e) => { onFiles([...e.target.files!]); e.target.value = ''; }} />
    </label>
  );
}

function JobRow({ job: j }: { job: Job }) {
  const percent = Math.floor((j.sent / j.size) * 100);
  return (
    <>
      <div className="grow" style={{ gap: 6 }}>
        <strong style={{ fontWeight: 500 }}>{j.name}</strong>
        {j.state !== 'FAILED' && <div className="track" role="progressbar" aria-label={`Subiendo ${j.name}`} aria-valuenow={percent}><i style={{ width: `${percent}%` }} /></div>}
        <small className={j.state === 'FAILED' ? 'error' : ''}>{j.error ?? [STEP[j.state], j.state !== 'WAITING' && `${percent} % · ${megas(j.sent)} de ${megas(j.size)}`].filter(Boolean).join(' · ')}</small>
      </div>
      {j.state === 'FAILED' && <Button kind="text" onClick={() => retryUpload(j.key)}>Reintentar</Button>}
      {j.state !== 'FINISHING' && <button type="button" className="icon-btn" aria-label={`Cancelar la carga de ${j.name}`} title="Cancelar" onClick={() => cancelUpload(j.key)}><Icon name="close" /></button>}
    </>
  );
}

/** Borrar pide confirmar en el mismo lugar: no se puede deshacer. */
function Remove({ video, area, onDone }: { video: VideoDto; area: Area; onDone: () => Promise<unknown> }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const remove = async () => {
    setBusy(true);
    try { await api(`/${area}/videos/${video.id}`, undefined, 'DELETE'); await onDone(); } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  if (!asking) return <Button kind="text" onClick={() => setAsking(true)}>Borrar</Button>;
  return (
    <div className="stack" style={{ gap: 12, flexBasis: '100%' }}>
      <Notice tone={error ? 'error' : 'warning'}>{error ?? 'Se borra el archivo y no se puede recuperar.'}</Notice>
      <div className="actions"><Button kind="text" onClick={() => setAsking(false)}>No borrar</Button><Button kind="danger" busy={busy} onClick={remove}>Borrar definitivamente</Button></div>
    </div>
  );
}

function Unfinished({ video, area, canEdit, onClose, onDone }: { video: VideoDto; area: Area; canEdit: boolean; onClose: () => void; onDone: () => Promise<unknown> }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string>();
  if (video.status === 'FAILED') {
    return (
      <Modal title="No se pudo procesar" onClose={onClose}>
        <div className="stack">
          <p>El archivo <strong>{video.fileName}</strong> llegó, pero está dañado o tiene un formato que no podemos leer. Probá que se vea bien en tu dispositivo, exportalo como MP4 (H.264) y subilo de nuevo.</p>
          {canEdit && <div className="row"><Remove video={video} area={area} onDone={async () => { await onDone(); onClose(); }} /></div>}
        </div>
      </Modal>
    );
  }
  return (
    <Modal title="Carga sin terminar" onClose={onClose}>
      <div className="stack">
        {error && <Notice>{error}</Notice>}
        <p>{canEdit ? <>Falta terminar de subir <strong>{video.fileName}</strong> ({megas(video.size)}). Elegí el mismo archivo y sigue desde donde quedó.</> : <>Todavía no terminó de subirse <strong>{video.fileName}</strong>.</>}</p>
        <input ref={input} type="file" accept={ACCEPT} hidden onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          const problem = resumeUpload(area, video, file);
          if (problem) setError(problem); else onClose();
        }} />
        {canEdit && <div className="row between"><Remove video={video} area={area} onDone={async () => { await onDone(); onClose(); }} /><Button onClick={() => input.current!.click()}>Elegir el archivo</Button></div>}
      </div>
    </Modal>
  );
}

function VideoModal({ video: v, area, options, onClose, onDone }: { video: VideoDto; area: Area; options?: VideoOptionsDto; onClose: () => void; onDone: () => Promise<unknown> }) {
  const staff = area === 'admin';
  const can = useCan();
  const approve = staff && can('VIDEOS', 'APPROVE');
  const processing = v.status === 'PROCESSING';
  const edit = staff ? can('VIDEOS', 'EDIT') : processing || v.status === 'DRAFT' || v.status === 'REJECTED';
  const { data: preview, error } = useApi<VideoPlaybackDto>(processing ? null : `/${area}/videos/${v.id}/preview`);
  const player = useRef<HTMLVideoElement>(null);
  // El primero: SWR pide otro al volver a la pestaña, y cambiarlo cortaría la reproducción.
  const [source, setSource] = useState<VideoPlaybackDto>();
  if (preview && !source) setSource(preview);
  const [unplayable, setUnplayable] = useState(false);
  const [asking, setAsking] = useState<'reject' | 'archive'>();
  // Qué hacer después de guardar: lo elige el botón que se tocó.
  const then = useRef<'publish' | 'submit' | null>(null);
  const finish = async () => { await onDone(); onClose(); };
  const form = useSubmit(async (d) => {
    await api(`/${area}/videos/${v.id}`, {
      title: value(d, 'title') ?? '', description: value(d, 'description'), discipline: value(d, 'discipline'), difficulty: d.get('difficulty'), equipment: value(d, 'equipment'),
      ...(staff && { teacherId: value(d, 'teacherId'), serviceIds: d.getAll('serviceIds') }),
    }, 'PUT');
    if (then.current) await api(`/${area}/videos/${v.id}/${then.current}`, undefined, 'POST');
    await finish();
  });
  if (asking) {
    return (
      <ReasonModal title={asking === 'reject' ? 'Pedir cambios' : 'Retirar de la biblioteca'} confirm={asking === 'reject' ? 'Enviar al profesor' : 'Retirar'} danger onClose={() => setAsking(undefined)}
        intro={asking === 'reject' ? 'El profesor recibe tu comentario por mail y puede corregirlo y volver a enviarlo.' : 'Los alumnos dejan de verlo. Después lo podés volver a publicar.'}
        action={async (reason) => { await api(`/admin/videos/${v.id}/${asking}`, { reason }); await finish(); }} />
    );
  }
  const f = form.fields;
  // Una biblioteca que se desactivó sigue apareciendo si el video la tiene.
  const libraries = [...(options?.services ?? []), ...v.services.filter((s) => options && !options.services.some((o) => o.id === s.id))];
  const teachers = [...(options?.teachers ?? []), ...(v.teacher && options && !options.teachers.some((x) => x.id === v.teacher!.id) ? [v.teacher] : [])];
  const act = (next: 'publish' | 'submit' | null) => () => { then.current = next; };
  return (
    <Modal title={v.title} onClose={onClose}>
      <form className="stack" onSubmit={form.onSubmit} noValidate>
        {(form.error ?? error) && <Notice>{form.error ?? error!.message}</Notice>}
        <div className="row"><Pill tone={VIDEO_STATUS[v.status].tone}>{VIDEO_STATUS[v.status].label}</Pill><small>{v.fileName} · {megas(v.size)}</small></div>
        {v.rejection && <Notice tone="warning">Cambios pedidos: {v.rejection}</Notice>}
        {processing && <Notice tone="info">Se está procesando. Ya podés completar los datos; vas a poder verlo y {staff ? 'publicarlo' : 'enviarlo a revisión'} cuando termine.</Notice>}
        {source && <VideoPlayer ref={player} source={source} poster={v.poster ?? undefined} onFail={() => setUnplayable(true)} />}
        {unplayable && <Notice tone="warning">{source?.hls ? 'No pudimos reproducir el video. Revisá tu conexión, cerrá esta ventana y volvé a abrirla.' : 'Este navegador no puede reproducir el archivo. Exportalo como MP4 (H.264) y volvé a subirlo.'}</Notice>}
        <fieldset className="plain stack" disabled={!edit}>
          <Field label="Título" name="title" defaultValue={v.title} error={f.title} />
          <div className="grid2">
            <Field label="Disciplina (opcional)" name="discipline" defaultValue={v.discipline ?? ''} error={f.discipline} />
            <Select label="Nivel" name="difficulty" defaultValue={v.difficulty} options={DIFFICULTIES.map((d) => [d, DIFFICULTY[d]])} />
          </div>
          <Field label="Qué se necesita (opcional)" name="equipment" defaultValue={v.equipment ?? ''} error={f.equipment} />
          <TextArea label="Descripción (opcional)" name="description" defaultValue={v.description ?? ''} error={f.description} />
          {staff && options && (
            <>
              <Select label="Profesor" name="teacherId" defaultValue={v.teacher?.id ?? ''} options={[['', 'FitnessMode, sin profesor'], ...teachers.map((x) => [x.id, x.name])]} />
              <fieldset className="plain"><legend>En qué biblioteca se ve</legend>
                {libraries.map((s) => <Check key={s.id} name="serviceIds" value={s.id} defaultChecked={v.services.some((x) => x.id === s.id)} label={s.name} />)}
                <small className={f.serviceIds ? 'error' : ''}>{f.serviceIds ?? 'Lo ve quien tenga alguna de las elegidas en su plan.'}</small>
              </fieldset>
            </>
          )}
        </fieldset>
        {edit && (
          <div className="actions">
            {approve && v.status === 'REVIEW' && <Button kind="danger" onClick={() => setAsking('reject')}>Pedir cambios</Button>}
            {approve && v.status === 'PUBLISHED' && <Button kind="danger" onClick={() => setAsking('archive')}>Retirar</Button>}
            <Button type="submit" kind="secondary" busy={form.busy} onClick={act(null)}>Guardar</Button>
            {approve && !processing && v.status !== 'PUBLISHED' && <Button type="submit" busy={form.busy} onClick={act('publish')}>{v.status === 'REVIEW' ? 'Aprobar y publicar' : 'Publicar'}</Button>}
            {!staff && !processing && <Button type="submit" busy={form.busy} onClick={act('submit')}>Enviar a revisión</Button>}
          </div>
        )}
        {(staff ? approve && v.status !== 'PUBLISHED' && v.status !== 'REVIEW' : edit) && <div className="row"><Remove video={v} area={area} onDone={finish} /></div>}
      </form>
    </Modal>
  );
}
