'use client';
import { VIDEO_MAX_BYTES, type VideoDto, type VideoUploadDto } from '@fm/domain';
import { useSyncExternalStore } from 'react';
import { mutate } from 'swr';
import { api } from './api';

/** Desde qué portal se sube. */
export type Area = 'admin' | 'teacher';
export interface Job { key: number; area: Area; id: string | null; name: string; size: number; sent: number; state: 'WAITING' | 'SENDING' | 'RETRYING' | 'FINISHING' | 'FAILED'; error?: string }

// Vive fuera de las pantallas: la carga sigue mientras se navega por el portal.
let jobs: Job[] = [];
const files = new Map<number, File>();
const listeners = new Set<() => void>();
let next = 1;
let running = false;
let current: { key: number; stop: AbortController } | null = null;

const none: Job[] = [];
export const useUploads = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => jobs, () => none);

const warn = (e: BeforeUnloadEvent) => e.preventDefault();
function set(value: Job[]) {
  const busy = (js: Job[]) => js.some((j) => j.state !== 'FAILED');
  if (busy(value) !== busy(jobs)) (busy(value) ? window.addEventListener : window.removeEventListener)('beforeunload', warn);
  jobs = value;
  listeners.forEach((l) => l());
}
const patch = (key: number, data: Partial<Job>) => set(jobs.map((j) => (j.key === key ? { ...j, ...data } : j)));
const drop = (key: number) => { files.delete(key); set(jobs.filter((j) => j.key !== key)); };
const refresh = (area: Area) => mutate((k) => typeof k === 'string' && k.startsWith(`/${area}/videos`));

/** Algunos sistemas no informan el tipo de los .mov. */
const typeOf = (f: File) => f.type || ({ mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' }[f.name.split('.').pop()!.toLowerCase()] ?? '');

function add(area: Area, file: File, id: string | null) {
  const job: Job = { key: next++, area, id, name: file.name, size: file.size, sent: 0, state: 'WAITING' };
  if (file.size > VIDEO_MAX_BYTES) { job.state = 'FAILED'; job.error = 'Supera los 10 GB.'; }
  files.set(job.key, file);
  set([...jobs, job]);
  void work();
}
export const uploadFiles = (area: Area, list: Iterable<File>) => { for (const f of list) add(area, f, null); };

/** Retoma una carga que quedó por la mitad. Tiene que ser el mismo archivo. */
export function resumeUpload(area: Area, video: VideoDto, file: File): string | null {
  if (file.name !== video.fileName || file.size !== video.size) return `No es el mismo archivo. Elegí ${video.fileName}.`;
  if (!jobs.some((j) => j.id === video.id)) add(area, file, video.id);
  return null;
}
export function retryUpload(key: number) { patch(key, { state: 'WAITING', error: undefined }); void work(); }

/** Saca la carga y borra lo que se había subido. */
export async function cancelUpload(key: number) {
  const job = jobs.find((j) => j.key === key);
  if (!job) return;
  drop(key);
  if (current?.key === key) current.stop.abort();
  // Si el pedido que la crea está en camino, la borra quien lo hizo.
  if (job.id) { await api(`/${job.area}/videos/${job.id}`, undefined, 'DELETE').catch(() => {}); await refresh(job.area); }
}

/** De a uno, para no repartir la conexión. */
async function work() {
  if (running) return;
  running = true;
  for (let job; (job = jobs.find((j) => j.state === 'WAITING'));) {
    const stop = new AbortController();
    current = { key: job.key, stop };
    try {
      await send(job, files.get(job.key)!, stop.signal);
      drop(job.key);
    } catch (e) {
      if (!stop.signal.aborted) patch(job.key, { state: 'FAILED', error: (e as Error).message });
    }
    current = null;
    await refresh(job.area);
  }
  running = false;
}

async function send({ key, area, id }: Job, file: File, signal: AbortSignal) {
  let upload: VideoUploadDto | null = null;
  if (!id) {
    const created = await api<{ id: string; upload: VideoUploadDto }>(`/${area}/videos`, { fileName: file.name, size: file.size, contentType: typeOf(file) });
    ({ id, upload } = created);
    if (signal.aborted) { await api(`/${area}/videos/${id}`, undefined, 'DELETE').catch(() => {}); return; }
    patch(key, { id });
  }
  for (let failures = 0; ;) {
    try {
      // Después de un corte se le pregunta al servidor hasta dónde llegó.
      upload ??= await api<VideoUploadDto>(`/${area}/videos/${id}/upload`);
      signal.throwIfAborted();
      patch(key, { state: 'SENDING', sent: upload.offset });
      while (upload.offset < file.size) {
        const from: number = upload.offset;
        const part = file.slice(from, from + upload.chunk);
        upload.offset = await put(upload.url, from, part, file.size, signal, (n) => patch(key, { sent: from + n }));
        failures = 0;
      }
      break;
    } catch (e) {
      signal.throwIfAborted();
      if (++failures > 6) throw new Error('Se cortó la carga. Revisá tu conexión y reintentá: sigue desde donde quedó.');
      upload = null;
      patch(key, { state: 'RETRYING' });
      await new Promise((r) => setTimeout(r, Math.min(30_000, 1000 * 2 ** failures)));
    }
  }
  patch(key, { state: 'FINISHING', sent: file.size });
  await api(`/${area}/videos/${id}/uploaded`, await probe(file));
}

// XMLHttpRequest y no fetch: es lo único que informa el avance de una subida.
const put = (url: string, from: number, part: Blob, total: number, signal: AbortSignal, onSent: (bytes: number) => void) => new Promise<number>((resolve, reject) => {
  const x = new XMLHttpRequest();
  const abort = () => x.abort();
  signal.addEventListener('abort', abort);
  x.open('PUT', url);
  x.setRequestHeader('content-type', 'application/octet-stream');
  x.setRequestHeader('content-range', `bytes ${from}-${from + part.size - 1}/${total}`);
  x.upload.onprogress = (e) => onSent(e.loaded);
  x.onloadend = () => {
    signal.removeEventListener('abort', abort);
    // Mux responde 308 hasta la última parte y dice cuánto guardó, que puede ser menos de lo que se mandó.
    if (x.status === 308) {
      const last = /-(\d+)$/.exec(x.getResponseHeader('range') ?? '')?.[1];
      resolve(last === undefined ? 0 : Number(last) + 1);
    } else if (x.status === 200 || x.status === 201) resolve(url.startsWith('/') ? JSON.parse(x.responseText).offset : total);
    else reject(new Error(`HTTP ${x.status}`));
  };
  x.send(part);
});

/** Duración e imagen, leídas en el navegador. Si no puede abrir el formato, van vacías. */
async function probe(file: File): Promise<{ seconds: number | null; poster: string | null }> {
  const video = document.createElement('video');
  const url = URL.createObjectURL(file);
  const wait = (event: string) => new Promise<void>((ok, no) => {
    video.addEventListener(event, () => ok(), { once: true });
    video.addEventListener('error', () => no(new Error()), { once: true });
    setTimeout(() => no(new Error()), 15_000);
  });
  let seconds: number | null = null;
  try {
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    const loaded = wait('loadeddata');
    video.src = url;
    await loaded;
    // Los WebM grabados en un navegador no traen la duración: se conoce al saltar hasta el final.
    if (video.duration === Infinity) {
      const end = wait('seeked');
      video.currentTime = 1e9;
      await end;
    }
    if (Number.isFinite(video.duration)) seconds = Math.round(video.duration);
    const seeked = wait('seeked');
    video.currentTime = Math.min(5, (seconds ?? 0) / 4);
    await seeked;
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = Math.round((640 * video.videoHeight) / video.videoWidth);
    canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
    return { seconds, poster: canvas.toDataURL('image/jpeg', 0.75).split(',')[1] ?? null };
  } catch {
    return { seconds, poster: null };
  } finally {
    video.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}
