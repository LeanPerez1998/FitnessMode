'use client';
import type { LibraryDto } from '@fm/domain';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { programKind, programProgress, VideoGrid, videoHref } from '@/components/library';
import { StudentShell } from '@/components/student';
import { Notice, Pill } from '@/components/ui';
import { useApi } from '@/lib/api';
import { DIFFICULTY } from '@/lib/labels';

export default function ProgramPage() {
  const { id } = useParams<{ id: string }>();
  return <StudentShell><Program id={id} /></StudentShell>;
}

function Program({ id }: { id: string }) {
  const { data, error } = useApi<LibraryDto>('/library');
  const p = data?.programs.find((x) => x.id === id);
  const progress = p && programProgress(p, data!.items);
  // Las semanas que todavía no tienen videos no se muestran.
  const weeks = p ? [...new Set(p.videos.map((v) => v.week))] : [];
  return (
    <div className="stack">
      <Link href="/biblioteca">Volver a los videos</Link>
      {error && <Notice>{error.message}</Notice>}
      {data && !p && <Notice tone="info">Este programa ya no está disponible, o tu plan no lo incluye.</Notice>}
      {p && progress && (
        <>
          <div className="row between">
            <div><h1>{p.title}</h1><p className="muted">{[programKind(p.weeks, p.videos.length), p.difficulty !== 'ALL' && DIFFICULTY[p.difficulty]].filter(Boolean).join(' · ')}</p></div>
            {!progress.next && <Pill tone="success">Completado</Pill>}
          </div>
          {p.description && <p style={{ whiteSpace: 'pre-line' }}>{p.description}</p>}
          <section className="card stack">
            <div className="track" role="img" aria-label={`Completaste ${progress.done} de ${progress.videos.length} videos`}><i style={{ width: `${(progress.done / progress.videos.length) * 100}%` }} /></div>
            <div className="row between">
              <small>Completaste {progress.done} de {progress.videos.length}</small>
              {progress.next && <Link className="btn secondary" href={videoHref(progress.next.id, id)}>{progress.started ? 'Seguir' : 'Empezar'}: {progress.next.title}</Link>}
            </div>
          </section>
          {weeks.map((w) => (
            <section key={w ?? 0} className="stack" style={{ gap: 12 }}>
              {w !== null && <h2>Semana {w}</h2>}
              <VideoGrid program={id} items={progress.videos.filter((v) => v.week === w)} />
            </section>
          ))}
        </>
      )}
    </div>
  );
}
