import { Logger } from '@nestjs/common';
import type { VideoPlaybackDto } from '@fm/domain';
import { SignJWT } from 'jose';
import { createPrivateKey, type KeyObject } from 'node:crypto';
import type { Config } from './config.js';
import type { Clock } from './db.js';
import { fail } from './http.js';
import { CHUNK, HOURS, VideoStore, type Asset, type NewAsset, type Stored, type Upload } from './video-store.js';

interface MuxUpload { id: string; url: string; status: 'waiting' | 'asset_created' | 'errored' | 'cancelled' | 'timed_out'; asset_id?: string }
interface MuxAsset { id: string; status: 'preparing' | 'ready' | 'errored'; duration?: number; playback_ids?: { id: string; policy: string }[] }

const API = 'https://api.mux.com/video/v1';
const WEEK = 7 * 24 * 3600;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Las cuatro claves de Mux, o null si falta alguna: la app sigue andando sin videos. */
export function muxKeys(c: Config): { auth: string; keyId: string; key: KeyObject } | null {
  if (!c.MUX_TOKEN_ID || !c.MUX_TOKEN_SECRET || !c.MUX_SIGNING_KEY || !c.MUX_PRIVATE_KEY) return null;
  try {
    return {
      auth: `Basic ${Buffer.from(`${c.MUX_TOKEN_ID}:${c.MUX_TOKEN_SECRET}`).toString('base64')}`,
      keyId: c.MUX_SIGNING_KEY, key: createPrivateKey(Buffer.from(c.MUX_PRIVATE_KEY, 'base64').toString()),
    };
  } catch {
    new Logger('Mux').error('MUX_PRIVATE_KEY no es una clave válida: los videos quedan apagados.');
    return null;
  }
}

/**
 * Mux. Mientras se carga, assetId es el de la carga; cuando el archivo llega pasa a ser el del video y aparece playbackId.
 * El estado se consulta: no hace falta que Mux pueda avisarnos, y anda igual en la computadora.
 */
export class MuxVideoStore extends VideoStore {
  readonly enabled = true;
  private readonly log = new Logger('Mux');

  constructor(private readonly keys: NonNullable<ReturnType<typeof muxKeys>>, private readonly webUrl: string, private readonly clock: Clock) {
    super();
  }

  /** null: Mux no lo tiene. */
  private async call<T>(method: string, path: string, body?: object): Promise<T | null> {
    const res = await fetch(`${API}${path}`, {
      method, headers: { authorization: this.keys.auth, 'content-type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(8000),
    }).catch((e: Error) => { throw this.down(method, path, e.message); });
    if (res.status === 404) return null;
    const text = await res.text();
    if (!res.ok) throw this.down(method, path, `${res.status} ${text.slice(0, 300)}`);
    return text ? (JSON.parse(text) as { data: T }).data : null;
  }
  private down(method: string, path: string, why: string) {
    this.log.error(`${method} ${path}: ${why}`);
    return fail(502, 'VIDEO_PROVIDER', 'El servicio de video no respondió. Probá de nuevo en unos minutos.');
  }

  /** Cuánto recibió. null: el enlace ya no sirve. */
  private async received(url: string, size: number): Promise<number | null> {
    const res = await fetch(url, { method: 'PUT', headers: { 'content-range': `bytes */${size}` }, signal: AbortSignal.timeout(8000) })
      .catch((e: Error) => { throw this.down('PUT', 'carga', e.message); });
    if (res.ok) return size;
    if (res.status !== 308) return null;
    const last = /-(\d+)$/.exec(res.headers.get('range') ?? '')?.[1];
    return last === undefined ? 0 : Number(last) + 1;
  }

  async create(a: NewAsset): Promise<Upload> {
    const u = await this.call<MuxUpload>('POST', '/uploads', {
      cors_origin: this.webUrl, timeout: WEEK,
      new_asset_settings: { playback_policies: ['signed'], video_quality: 'basic', max_resolution_tier: '1080p', meta: { title: a.title } },
    });
    return { assetId: u!.id, upload: { url: u!.url, offset: 0, chunk: CHUNK } };
  }

  async resume(a: Asset & NewAsset): Promise<Upload> {
    const u = await this.call<MuxUpload>('GET', `/uploads/${a.assetId}`);
    if (u?.status === 'asset_created') return { assetId: a.assetId, upload: { url: '', offset: a.size, chunk: CHUNK } };
    const offset = u?.status === 'waiting' ? await this.received(u.url, a.size) : null;
    // Venció o falló: se empieza otra carga.
    return offset === null ? this.create(a) : { assetId: a.assetId, upload: { url: u!.url, offset, chunk: CHUNK } };
  }

  async finish(a: Asset): Promise<Stored | null> {
    // Mux tarda un momento en crear el video después del último byte.
    for (let tries = 0; tries < 8; tries++) {
      const u = await this.call<MuxUpload>('GET', `/uploads/${a.assetId}`);
      if (u?.asset_id) return this.check({ ...a, assetId: u.asset_id });
      if (u?.status !== 'waiting' || (await this.received(u.url, a.size)) !== a.size) return null;
      await wait(1000);
    }
    return null;
  }

  async check(a: Asset): Promise<Stored> {
    const v = await this.call<MuxAsset>('GET', `/assets/${a.assetId}`);
    const playbackId = v?.playback_ids?.find((p) => p.policy === 'signed')?.id ?? null;
    if (!v || v.status === 'errored' || (v.status === 'ready' && !playbackId)) return { assetId: a.assetId, playbackId, state: 'FAILED', seconds: null };
    return { assetId: a.assetId, playbackId, state: v.status === 'ready' ? 'READY' : 'PROCESSING', seconds: v.duration ? Math.round(v.duration) : null };
  }

  private sign = (playbackId: string, aud: 'v' | 't', expiresAt: Date, claims: object = {}) =>
    new SignJWT({ ...claims, kid: this.keys.keyId }).setProtectedHeader({ alg: 'RS256', kid: this.keys.keyId }).setSubject(playbackId).setAudience(aud).setExpirationTime(expiresAt).sign(this.keys.key);

  async playback(a: Asset): Promise<VideoPlaybackDto> {
    // Quedó de antes de conectar Mux.
    if (!a.playbackId) throw fail(409, 'NOT_STORED', 'Este video no está en el servicio de video. Hay que volver a subirlo.');
    // Al vencer se corta aunque esté a la mitad: tiene que durar más que el video.
    const expiresAt = new Date(this.clock.now().getTime() + 4 * HOURS + (a.seconds ?? 0) * 1000);
    return { url: `https://stream.mux.com/${a.playbackId}.m3u8?token=${await this.sign(a.playbackId, 'v', expiresAt)}`, expiresAt: expiresAt.toISOString(), hls: true };
  }

  async poster(a: Asset): Promise<Uint8Array<ArrayBuffer> | null> {
    if (!a.playbackId) return null;
    const token = await this.sign(a.playbackId, 't', new Date(this.clock.now().getTime() + HOURS), { width: 640 });
    const res = await fetch(`https://image.mux.com/${a.playbackId}/thumbnail.jpg?token=${token}`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
    return res?.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  }

  async remove(a: Asset): Promise<void> {
    if (a.playbackId) return void (await this.call('DELETE', `/assets/${a.assetId}`));
    const u = await this.call<MuxUpload>('GET', `/uploads/${a.assetId}`);
    if (u?.asset_id) await this.call('DELETE', `/assets/${u.asset_id}`);
    else if (u?.status === 'waiting') await this.call('PUT', `/uploads/${a.assetId}/cancel`);
  }
}
