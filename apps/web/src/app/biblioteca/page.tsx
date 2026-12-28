'use client';
import { DIFFICULTIES, type LibraryDto, type LibraryItemDto } from '@fm/domain';
import { useState } from 'react';
import { ProgramGrid, VideoGrid } from '@/components/library';
import { StudentShell } from '@/components/student';
import { Chips, Notice, Select } from '@/components/ui';
import { useApi } from '@/lib/api';
import { DIFFICULTY } from '@/lib/labels';

const LENGTHS = { '': [0, Infinity], short: [0, 20], medium: [20, 40], long: [40, Infinity] } as const;
const TABS: Record<'all' | 'favorites' | 'completed', (v: LibraryItemDto) => boolean> = { all: () => true, favorites: (v) => v.favorite, completed: (v) => v.completed };

export default function LibraryPage() {
  return <StudentShell><Library /></StudentShell>;
}

function Library() {
  const { data, error } = useApi<LibraryDto>('/library');
  const [tab, setTab] = useState<keyof typeof TABS>('all');
  const [filter, setFilter] = useState({ discipline: '', teacher: '', difficulty: '', length: '' });
  const items = data?.items ?? [];
  const unique = (xs: (string | null)[]) => [...new Set(xs.filter((x) => x !== null))].sort();
  const [disciplines, teachers] = [unique(items.map((v) => v.discipline)), unique(items.map((v) => v.teacher))];
  const [min, max] = LENGTHS[filter.length as keyof typeof LENGTHS];
  const list = items.filter((v) => TABS[tab](v) && (!filter.discipline || v.discipline === filter.discipline) && (!filter.teacher || v.teacher === filter.teacher)
    && (!filter.difficulty || v.difficulty === filter.difficulty || v.difficulty === 'ALL') && (!filter.length || (v.seconds !== null && v.seconds / 60 >= min && v.seconds / 60 < max)));
  const watching = items.filter((v) => v.position > 0).sort((a, b) => b.watchedAt!.localeCompare(a.watchedAt!));
  const filtering = tab !== 'all' || Object.values(filter).some(Boolean);
  const set = (k: keyof typeof filter) => (e: { target: { value: string } }) => setFilter({ ...filter, [k]: e.target.value });
  return (
    <div className="stack">
      <div><h1>Videos</h1><p className="muted">Clases grabadas para entrenar cuando quieras.</p></div>
      {error && <Notice>{error.message}</Notice>}
      {data && !data.included && <Notice tone="info">Tu plan no incluye la biblioteca de videos. Escribinos para sumarla.</Notice>}
      {data?.included && !items.length && <p className="card empty">Todavía no hay videos. Muy pronto vas a encontrar clases acá.</p>}
      {items.length > 0 && (
        <>
          {!filtering && watching.length > 0 && <section className="stack" style={{ gap: 12 }}><h2>Seguir viendo</h2><VideoGrid items={watching.slice(0, 4)} /></section>}
          {!filtering && data!.programs.length > 0 && <section className="stack" style={{ gap: 12 }}><h2>Programas y series</h2><ProgramGrid programs={data!.programs} items={items} /></section>}
          <Chips label="Mostrar" value={tab} onChange={setTab} options={[{ value: 'all', label: 'Todos', count: items.length }, { value: 'favorites', label: 'Favoritos', count: items.filter(TABS.favorites).length }, { value: 'completed', label: 'Completados', count: items.filter(TABS.completed).length }]} />
          <details open={Object.values(filter).some(Boolean) || undefined}><summary>Filtrar por disciplina, profesor, nivel o duración</summary><div className="filters" style={{ marginTop: 12 }}>
            {disciplines.length > 1 && <Select label="Disciplina" value={filter.discipline} onChange={set('discipline')} options={[['', 'Todas'], ...disciplines.map((d) => [d, d])]} />}
            {teachers.length > 1 && <Select label="Profesor" value={filter.teacher} onChange={set('teacher')} options={[['', 'Todos'], ...teachers.map((x) => [x, x])]} />}
            <Select label="Nivel" value={filter.difficulty} onChange={set('difficulty')} options={[['', 'Todos'], ...DIFFICULTIES.filter((d) => d !== 'ALL').map((d) => [d, DIFFICULTY[d]])]} />
            <Select label="Duración" value={filter.length} onChange={set('length')} options={[['', 'Todas'], ['short', 'Menos de 20 min'], ['medium', 'De 20 a 40 min'], ['long', '40 min o más']]} />
          </div></details>
          {list.length ? <VideoGrid items={list} /> : <p className="card empty">No hay videos con ese filtro.</p>}
        </>
      )}
    </div>
  );
}
