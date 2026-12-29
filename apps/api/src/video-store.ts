import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { jwtVerify, SignJWT } from 'jose';
import { createWriteStream } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { mkdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { VideoPlaybackDto, VideoUploadDto } from '@fm/domain';
import { CONFIG, type Config } from './config.js';
import { deriveKey } from './crypto.js';
import { Clock } from './db.js';
import { fail } from './http.js';

export interface NewAsset { size: number; contentType: string; title: string }
/** playbackId: con qué se reproduce, si el proveedor usa otro identificador. */
export interface Asset { assetId: string; playbackId: string | null; size: number; contentType: string; seconds: number | null }
export interface Upload { assetId: string; upload: VideoUploadDto }
/** Un archivo que ya llegó. seconds null: el proveedor no sabe cuánto dura. */
export interface Stored { assetId: string; playbackId: string | null; state: 'PROCESSING' | 'READY' | 'FAILED'; seconds: number | null }

/**
 * Dónde se guardan y desde dónde se reproducen los videos. Con las claves de Mux se usa Mux
 * (mux-video-store.ts); sin ellas, el simulado de abajo.
 */
export abstract class VideoStore {
  /** Sin proveedor, la app funciona igual y no muestra los videos. */
  abstract readonly enabled: boolean;
  /** Permiso para mandar el archivo directo al proveedor. */
  abstract create(asset: NewAsset): Promise<Upload>;
  /** Para seguir una carga desde donde haya quedado. Si venció devuelve otra, con otro assetId. */
  abstract resume(asset: Asset & NewAsset): Promise<Upload>;
  /** Cierra la carga. null: el archivo todavía no llegó entero. */
  abstract finish(asset: Asset): Promise<Stored | null>;
  /** Cómo va el procesamiento. */
  abstract check(asset: Asset): Promise<Stored>;
  /** Enlace que vence, para que no sirva compartirlo. */
  abstract playback(asset: Asset): Promise<VideoPlaybackDto>;
  /** Imagen JPEG, por si el navegador que lo subió no pudo sacarla. */
  abstract poster(asset: Asset): Promise<Uint8Array<ArrayBuffer> | null>;
  abstract remove(asset: Asset): Promise<void>;
}

export const CHUNK = 8 * 1024 * 1024;
export const HOURS = 60 * 60_000;
type Use = 'upload' | 'play';

/** Proveedor simulado: guarda los archivos en el disco, sin convertirlos. Solo para desarrollo y pruebas. */
@Injectable()
export class LocalVideoStore extends VideoStore {
  readonly enabled: boolean;
  private readonly dir: string;
  private readonly key: Buffer;
  private readonly writing = new Set<string>();

  constructor(@Inject(CONFIG) config: Config, private readonly clock: Clock) {
    super();
    // En Vercel el disco no se conserva: ahí queda apagado hasta tener un proveedor.
    this.enabled = config.NODE_ENV !== 'production';
    this.dir = config.NODE_ENV === 'test' ? join(tmpdir(), `fm-videos-${process.pid}`) : resolve(import.meta.dirname, '../../../.data/videos');
    this.key = deriveKey(config.APP_SECRET, 'videos');
  }

  private path = (assetId: string) => join(this.dir, assetId);
  private received = (assetId: string) => stat(this.path(assetId)).then((s) => s.size, () => 0);

  private async link(use: Use, a: { assetId: string; size: number; contentType: string }, ttl: number) {
    const expiresAt = new Date(this.clock.now().getTime() + ttl);
    const token = await new SignJWT({ use, size: a.size, type: a.contentType }).setProtectedHeader({ alg: 'HS256' }).setSubject(a.assetId).setExpirationTime(expiresAt).sign(this.key);
    return { url: `/api/videos/files/${token}`, expiresAt: expiresAt.toISOString() };
  }

  private async open(token: string, use: Use): Promise<{ assetId: string; size: number; contentType: string }> {
    const claims = this.enabled && await jwtVerify(token, this.key, { algorithms: ['HS256'], currentDate: this.clock.now() }).then((r) => r.payload, () => null);
    if (!claims || claims.use !== use) throw fail(403, 'BAD_LINK', 'El enlace venció. Volvé a abrir el video.');
    return { assetId: claims.sub!, size: claims.size as number, contentType: claims.type as string };
  }

  create = (a: NewAsset) => this.resume({ ...a, assetId: randomUUID() });
  async resume(a: { assetId: string; size: number; contentType: string }): Promise<Upload> {
    return { assetId: a.assetId, upload: { url: (await this.link('upload', a, 24 * HOURS)).url, offset: await this.received(a.assetId), chunk: CHUNK } };
  }
  finish = async (a: Asset) => ((await this.received(a.assetId)) === a.size ? this.check(a) : null);
  // No convierte: queda listo al llegar.
  check = async (a: Asset): Promise<Stored> => ({ assetId: a.assetId, playbackId: null, state: 'READY', seconds: null });
  playback = async (a: Asset): Promise<VideoPlaybackDto> => ({ ...(await this.link('play', a, 4 * HOURS)), hls: false });
  poster = async () => null;
  remove = (a: Asset) => rm(this.path(a.assetId), { force: true });

  // --- Lo que haría el servidor del proveedor ---

  /** Suma una parte al final del archivo. Si la conexión se corta, lo que llegó queda y se sigue desde ahí. */
  async write(token: string, req: Request): Promise<{ offset: number }> {
    const { assetId, size } = await this.open(token, 'upload');
    const start = Number(/^bytes (\d+)-/.exec(req.headers['content-range'] ?? '')?.[1] ?? NaN);
    if (this.writing.has(assetId)) throw fail(409, 'BUSY', 'Este video ya se está subiendo desde otra ventana.');
    this.writing.add(assetId);
    try {
      const offset = await this.received(assetId);
      if (start !== offset) throw fail(409, 'BAD_OFFSET', 'La carga quedó en otro punto.', { offset });
      let left = Math.min(size - offset, CHUNK);
      const guard = new Transform({
        transform(part: Buffer, _, done) {
          left -= part.length;
          if (left < 0) done(fail(413, 'TOO_BIG', 'El archivo es más grande de lo que se avisó.'));
          else done(null, part);
        },
      });
      await mkdir(this.dir, { recursive: true });
      await pipeline(req, guard, createWriteStream(this.path(assetId), { flags: 'a' }));
      return { offset: await this.received(assetId) };
    } finally {
      this.writing.delete(assetId);
    }
  }

  async file(token: string): Promise<{ root: string; name: string; contentType: string }> {
    const { assetId, contentType } = await this.open(token, 'play');
    return { root: this.dir, name: assetId, contentType };
  }
}
