import type { LibraryItemDto } from '@fm/domain';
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

export const VideoGrid = ({ items }: { items: LibraryItemDto[] }) => (
  <ul className="videos">
    {items.map((v) => (
      <li key={v.id}>
        <Link href={`/biblioteca/${v.id}`}>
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
