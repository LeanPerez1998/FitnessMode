import type { LibraryItemDto, LibraryProgramDto } from '@fm/domain';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import { DIFFICULTY } from '@/lib/labels';
import { Icon } from './ui';

/** 75 → "1:15". 3675 → "1:01:15". */
export const duration = (s: number) => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
  .filter((n, i) => i > 0 || n > 0).map((n, i) => (i ? String(n).padStart(2, '0') : n)).join(':');

export const Thumb = ({ poster, seconds, seen = 0 }: { poster: string | null; seconds: number | null; seen?: number }) => (
  <span className="thumb">
    <Icon name="video" />
    {poster && <img src={poster} alt="" loading="lazy" />}
    {seconds !== null && <span>{duration(seconds)}</span>}
    {seen > 0 && <i style={{ '--seen': `${seen * 100}%` } as CSSProperties} />}
  </span>
);

/** Con programa, el reproductor sabe cuál sigue. */
export const videoHref = (id: string, program?: string) => `/biblioteca/${id}${program ? `?programa=${program}` : ''}`;
export const programKind = (weeks: number | null, videos: number) => `${weeks ? `Programa de ${weeks} semanas` : 'Serie'} · ${videos} ${videos === 1 ? 'video' : 'videos'}`;

/** Suma a cada video del programa su avance, que está en la biblioteca. */
export function programProgress(p: LibraryProgramDto, items: LibraryItemDto[]) {
  const byId = new Map(items.map((v) => [v.id, v]));
  const videos = p.videos.flatMap(({ id, week }) => { const v = byId.get(id); return v ? [{ ...v, week }] : []; });
  return { videos, done: videos.filter((v) => v.completed).length, next: videos.find((v) => !v.completed), started: videos.some((v) => v.completed || v.position > 0) };
}

export const ProgramGrid = ({ programs, items }: { programs: LibraryProgramDto[]; items: LibraryItemDto[] }) => (
  <ul className="videos">
    {programs.map((p) => {
      const { videos, done, next, started } = programProgress(p, items);
      return (
        <li key={p.id}>
          <Link href={`/biblioteca/programa/${p.id}`}>
            <Thumb poster={videos.find((v) => v.poster)?.poster ?? null} seconds={null} seen={videos.length ? done / videos.length : 0} />
            <span><strong style={{ fontWeight: 600 }}>{p.title}</strong><small>{programKind(p.weeks, videos.length)}</small>{started && <small>{next ? `Completaste ${done} de ${videos.length}` : 'Completado'}</small>}</span>
          </Link>
        </li>
      );
    })}
  </ul>
);

export const VideoGrid = ({ items, program }: { items: LibraryItemDto[]; program?: string }) => (
  <ul className="videos">
    {items.map((v) => (
      <li key={v.id}>
        <Link href={videoHref(v.id, program)}>
          <Thumb poster={v.poster} seconds={v.seconds} seen={v.position && v.seconds ? v.position / v.seconds : v.completed ? 1 : 0} />
          <span>
            <strong style={{ fontWeight: 600 }}>{v.title}</strong>
            <small>{[v.teacher, v.discipline, v.difficulty !== 'ALL' && DIFFICULTY[v.difficulty]].filter(Boolean).join(' · ')}</small>
            {(v.completed || v.favorite) && <small>{[v.completed && 'Completado', v.favorite && 'Favorito'].filter(Boolean).join(' · ')}</small>}
          </span>
        </Link>
      </li>
    ))}
  </ul>
);
