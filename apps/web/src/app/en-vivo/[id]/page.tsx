'use client';
import type { LiveDto, LiveEntryDto } from '@fm/domain';
import type { DisconnectReason, LocalAudioTrack, LocalVideoTrack } from 'livekit-client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useNow } from '@/components/live-link';
import { PreJoin } from '@/components/live-prejoin';
import { LiveRoom } from '@/components/live-room';
import { Button, Logo, Notice } from '@/components/ui';
import { api, useApi } from '@/lib/api';
import { connect, endText, leave, type Session } from '@/lib/live';
import { clock, whenLabel } from '@/lib/time';

export default function LivePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: live, error, mutate } = useApi<LiveDto>(`/live/${id}`);
  const [session, setSession] = useState<Session>();
  const [over, setOver] = useState<string>();
  const current = useRef<Session>(undefined);
  const now = useNow(10_000);

  useEffect(() => { if (error?.status === 401) router.replace('/login'); }, [error, router]);
  useEffect(() => () => { if (current.current) void leave(current.current); }, []);
  // Abre sola cuando llega la hora.
  const opening = live?.state === 'EARLY' && now >= Date.parse(live.opensAt);
  useEffect(() => { if (opening) void mutate(); }, [opening, now, mutate]);

  const enter = async (video: LocalVideoTrack | null, audio: LocalAudioTrack | null) => {
    const s = await connect(await api<LiveEntryDto>(`/live/${id}/enter`, {}), video, audio);
    current.current = s;
    setOver(undefined);
    setSession(s);
  };
  const exit = (reason?: DisconnectReason) => {
    const s = current.current;
    if (!s) return;
    current.current = undefined;
    void leave(s);
    setSession(undefined);
    setOver(endText(reason));
    void mutate();
  };

  if (session) return <LiveRoom session={session} onExit={exit} />;
  return (
    <main className="live-door">
      <Logo />
      {error && error.status !== 401 && <><Notice>{error.message}</Notice><Link className="btn secondary" href="/">Volver</Link></>}
      {live && !error && (
        <div className="stack">
          <div><h1>{live.title}</h1><p className="date muted">{whenLabel(live.startsAt, live.endsAt)}{live.role === 'STUDENT' && `, con ${live.teacher}`}</p></div>
          {live.state === 'ENDED' ? <Notice tone="info">La clase terminó.</Notice> : over && <Notice tone="info">{over}</Notice>}
          {live.state === 'EARLY' && <Notice tone="info">La sala abre a las {clock(live.opensAt)}. Podés dejar esta pantalla abierta: se habilita sola.</Notice>}
          {live.state === 'OPEN' && (over ? <Button onClick={() => setOver(undefined)}>Volver a entrar</Button> : <PreJoin live={live} onEnter={enter} />)}
          <Link href={live.role === 'TEACHER' ? '/profesor/agenda' : '/agenda'}>Volver a la agenda</Link>
        </div>
      )}
    </main>
  );
}
