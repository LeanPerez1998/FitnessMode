'use client';
import { DIFFICULTIES, PROGRAM_MAX_VIDEOS, PROGRAM_MAX_WEEKS, type ProgramDto, type ProgramVideoDto, type VideosPageDto } from '@fm/domain';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api, query, useApi, useCan, value } from '@/lib/api';
import { DIFFICULTY, VIDEO_STATUS } from '@/lib/labels';
import { programKind, Thumb } from './library';
import { Button, Field, Icon, Notice, Pill, Select, TextArea, useSubmit } from './ui';

const BASE = '/admin/videos/programas';
const State = ({ published }: { published: boolean }) => <Pill tone={published ? 'success' : 'info'}>{published ? 'Publicado' : 'Borrador'}</Pill>;

export function Programs() {
  const can = useCan();
  const { data, error } = useApi<ProgramDto[]>('/admin/programs');
  return (
    <div className="stack">
      <Link href="/admin/videos">Volver a los videos</Link>
      <div className="row between">
        <div><h1>Programas y series</h1><p className="muted">Ordená los videos por semanas o como una serie para seguir de a uno.</p></div>
        {can('VIDEOS', 'EDIT') && <Link className="btn secondary" href={`${BASE}/nuevo`}>Crear programa</Link>}
      </div>
      {error && <Notice>{error.message}</Notice>}
      {data && (
        <section className="card">
          {!data.length && <p className="empty">Todavía no hay programas.</p>}
          <ul className="list">
            {data.map((p) => {
              const hidden = p.videos.filter((v) => v.status !== 'PUBLISHED').length;
              return (
                <li key={p.id}>
                  <Link className="row-btn" href={`${BASE}/${p.id}`}>
                    <Thumb poster={p.videos.find((v) => v.poster)?.poster ?? null} seconds={null} />
                    <span className="grow">
                      <strong style={{ fontWeight: 600 }}>{p.title}</strong>
                      <small>{[programKind(p.weeks, p.videos.length), p.difficulty !== 'ALL' && DIFFICULTY[p.difficulty]].filter(Boolean).join(' · ')}</small>
                      {hidden > 0 && <small>Sin publicar: {hidden}. Los alumnos no los ven.</small>}
                    </span>
                    <State published={p.published} />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

export function ProgramEditor({ id }: { id: string }) {
  const isNew = id === 'nuevo';
  // Sin caché: se edita siempre la última versión, y no cambia sola al volver a la pestaña.
  const [data, setData] = useState<ProgramDto>();
  const [error, setError] = useState<Error>();
  useEffect(() => { if (!isNew) api<ProgramDto>(`/admin/programs/${id}`).then(setData, setError); }, [id, isNew]);
  return (
    <div className="stack">
      <Link href={BASE}>Volver a los programas</Link>
      {error && <Notice>{error.message}</Notice>}
      {(isNew || data) && <Editor program={data} />}
    </div>
  );
}

function Editor({ program }: { program?: ProgramDto }) {
  const router = useRouter();
  const can = useCan();
  const edit = can('VIDEOS', 'EDIT');
  const approve = can('VIDEOS', 'APPROVE');
  const [weeks, setWeeks] = useState(program ? program.weeks : 4);
  const [videos, setVideos] = useState(program?.videos ?? []);
  const [target, setTarget] = useState(1);
  const [asking, setAsking] = useState(false);
  const published = program?.published ?? false;
  const publish = useRef(published);
  const form = useSubmit(async (d) => {
    await api(program ? `/admin/programs/${program.id}` : '/admin/programs', {
      published: publish.current, title: value(d, 'title') ?? '', description: value(d, 'description'), difficulty: d.get('difficulty'), weeks, videos: videos.map((v) => ({ id: v.id, week: v.week })),
    }, program ? 'PUT' : 'POST');
    router.push(BASE);
  });
  const remove = useSubmit(async () => { await api(`/admin/programs/${program!.id}`, undefined, 'DELETE'); router.push(BASE); });

  const changeWeeks = (n: number | null) => {
    setWeeks(n);
    setTarget((t) => Math.min(t, n ?? 1));
    // Al achicarlo, lo que queda afuera pasa a la última semana.
    setVideos((vs) => vs.map((v) => ({ ...v, week: n && Math.min(v.week ?? 1, n) })));
  };
  const setWeek = (v: ProgramVideoDto, week: number) => setVideos((vs) => [...vs.filter((x) => x.id !== v.id), { ...v, week }]);
  /** Cambia de lugar con el de al lado, dentro de su semana. */
  const move = (v: ProgramVideoDto, by: -1 | 1) => setVideos((vs) => {
    const group = vs.filter((x) => x.week === v.week);
    const other = group[group.indexOf(v) + by];
    return other ? vs.map((x) => (x === v ? other : x === other ? v : x)) : vs;
  });
  const act = (next: boolean) => () => { publish.current = next; };
  const f = form.fields;
  const shared = videos.length > 1 && !videos[0]!.services.some((s) => videos.every((v) => v.services.some((x) => x.id === s.id)));
  const list = (week: number | null) => {
    const group = videos.filter((v) => v.week === week);
    if (!group.length) return <p className="muted">{week ? 'Sin videos en esta semana.' : 'Todavía no agregaste videos.'}</p>;
    return (
      <ol className="list">
        {group.map((v, i) => (
          <li key={v.id}>
            <span className="row-btn" style={{ flex: '1 1 260px', cursor: 'default' }}>
              <Thumb poster={v.poster} seconds={v.seconds} />
              <span className="grow"><strong style={{ fontWeight: 600 }}>{v.title}</strong><small>{v.services.map((s) => s.name).join(', ') || 'Falta elegir la biblioteca'}</small>{v.status !== 'PUBLISHED' && <small>{VIDEO_STATUS[v.status].label}: los alumnos no lo ven</small>}</span>
            </span>
            {edit && (
              <span className="row" style={{ gap: 0 }}>
                {weeks && <select className="week" aria-label={`Semana de ${v.title}`} value={v.week ?? 1} onChange={(e) => setWeek(v, Number(e.target.value))}>{Array.from({ length: weeks }, (_, w) => <option key={w} value={w + 1}>Semana {w + 1}</option>)}</select>}
                <button type="button" className="icon-btn" disabled={!i} aria-label={`Subir ${v.title}`} title="Subir" onClick={() => move(v, -1)}><Icon name="up" /></button>
                <button type="button" className="icon-btn" disabled={i === group.length - 1} aria-label={`Bajar ${v.title}`} title="Bajar" onClick={() => move(v, 1)}><Icon name="down" /></button>
                <button type="button" className="icon-btn" aria-label={`Quitar ${v.title}`} title="Quitar" onClick={() => setVideos((vs) => vs.filter((x) => x.id !== v.id))}><Icon name="close" /></button>
              </span>
            )}
          </li>
        ))}
      </ol>
    );
  };
  return (
    <>
      <div className="row between"><h1>{program?.title ?? 'Nuevo programa'}</h1><State published={published} /></div>
      <form id="program" className="card stack" onSubmit={form.onSubmit} noValidate>
        <fieldset className="plain stack" disabled={!edit}>
          <Field label="Título" name="title" defaultValue={program?.title} error={f.title} placeholder="Core en 4 semanas" />
          <div className="grid2">
            <Select label="Formato" value={weeks ?? ''} onChange={(e) => changeWeeks(Number(e.target.value) || null)} options={[['', 'Serie, sin semanas'], ...Array.from({ length: PROGRAM_MAX_WEEKS - 1 }, (_, i) => [String(i + 2), `Programa de ${i + 2} semanas`])]} />
            <Select label="Nivel" name="difficulty" defaultValue={program?.difficulty ?? 'ALL'} options={DIFFICULTIES.map((d) => [d, DIFFICULTY[d]])} />
          </div>
          <TextArea label="Descripción (opcional)" name="description" defaultValue={program?.description ?? ''} error={f.description} />
        </fieldset>
      </form>
      {shared && <Notice tone="warning">Los videos no comparten una misma biblioteca. Cada alumno va a ver solo los que incluye su plan.</Notice>}
      {weeks
        ? Array.from({ length: weeks }, (_, i) => <section key={i} className="card"><h2>Semana {i + 1}</h2>{list(i + 1)}</section>)
        : <section className="card"><h2>Videos de la serie</h2>{list(null)}</section>}
      {edit && <Picker taken={videos.map((v) => v.id)} weeks={weeks} target={target} onTarget={setTarget} onAdd={(v) => setVideos((vs) => [...vs, { ...v, week: weeks && target }])} />}
      {(form.error ?? f.videos ?? remove.error) && <Notice>{form.error ?? f.videos ?? remove.error}</Notice>}
      {Object.keys(f).some((k) => k !== 'videos') && <Notice>Revisá los datos marcados arriba.</Notice>}
      {edit && (
        <div className="row between">
          <div className="row">
            {program && approve && !published && !asking && <Button kind="text" onClick={() => setAsking(true)}>Borrar programa</Button>}
            {asking && <form className="row" onSubmit={remove.onSubmit}><small>Los videos quedan en la biblioteca.</small><Button kind="text" onClick={() => setAsking(false)}>No borrar</Button><Button type="submit" kind="danger" busy={remove.busy}>Borrar definitivamente</Button></form>}
            {approve && published && <Button kind="danger" busy={form.busy} onClick={() => { publish.current = false; document.querySelector<HTMLFormElement>('#program')!.requestSubmit(); }}>Dejar de publicar</Button>}
          </div>
          <div className="row">
            <Button type="submit" form="program" kind={approve && !published ? 'secondary' : 'primary'} busy={form.busy} onClick={act(published)}>{published ? 'Guardar' : 'Guardar borrador'}</Button>
            {approve && !published && <Button type="submit" form="program" busy={form.busy} onClick={act(true)}>Publicar</Button>}
          </div>
        </div>
      )}
    </>
  );
}

function Picker({ taken, weeks, target, onTarget, onAdd }: { taken: string[]; weeks: number | null; target: number; onTarget: (w: number) => void; onAdd: (v: Omit<ProgramVideoDto, 'week'>) => void }) {
  const [q, setQ] = useState('');
  const { data, error } = useApi<VideosPageDto>(`/admin/videos?${query({ q })}`);
  const ready = data?.items.filter((v) => !['UPLOADING', 'PROCESSING', 'FAILED'].includes(v.status)) ?? [];
  const found = ready.filter((v) => !taken.includes(v.id));
  const full = taken.length >= PROGRAM_MAX_VIDEOS;
  return (
    <section className="card stack">
      <h2>Agregar videos</h2>
      <form className="row" style={{ alignItems: 'flex-end' }} onSubmit={(e) => { e.preventDefault(); setQ(value(new FormData(e.currentTarget), 'q') ?? ''); }}>
        <div style={{ flex: '1 1 220px' }}><Field label="Buscar por título, disciplina o profesor" name="q" type="search" /></div>
        <Button type="submit" kind="secondary">Buscar</Button>
        {weeks && <div style={{ width: 160 }}><Select label="Agregar a" value={target} onChange={(e) => onTarget(Number(e.target.value))} options={Array.from({ length: weeks }, (_, i) => [String(i + 1), `Semana ${i + 1}`])} /></div>}
      </form>
      {error && <Notice>{error.message}</Notice>}
      {full && <Notice tone="info">Llegaste al máximo de {PROGRAM_MAX_VIDEOS} videos.</Notice>}
      {data && !found.length && <p className="empty">{ready.length ? 'Ya agregaste todos estos videos.' : q ? 'No encontramos videos con esa búsqueda.' : 'Primero subí algún video.'}</p>}
      <ul className="list">
        {found.map((v) => (
          <li key={v.id}>
            <span className="row-btn" style={{ flex: '1 1 260px', cursor: 'default' }}>
              <Thumb poster={v.poster} seconds={v.seconds} />
              <span className="grow"><strong style={{ fontWeight: 600 }}>{v.title}</strong><small>{[v.teacher?.name ?? 'FitnessMode', v.discipline, v.status !== 'PUBLISHED' && VIDEO_STATUS[v.status].label].filter(Boolean).join(' · ')}</small></span>
            </span>
            <Button kind="secondary" disabled={full} aria-label={`Agregar ${v.title}`} onClick={() => onAdd({ id: v.id, title: v.title, status: v.status, seconds: v.seconds, poster: v.poster, services: v.services })}>Agregar</Button>
          </li>
        ))}
      </ul>
      {data && data.total > data.items.length && <small>Hay más videos: buscá por nombre para encontrarlos.</small>}
    </section>
  );
}
