'use client';
import { TEACHER_IDENTITY, type LiveEntryDto, type LiveMessage, type LiveRoomState } from '@fm/domain';
import { AudioPresets, ConnectionState, DisconnectReason, Room, RoomEvent, Track, VideoPresets, type LocalAudioTrack, type LocalVideoTrack, type Participant } from 'livekit-client';
import { useEffect, useReducer, useRef } from 'react';
import { api, ApiError } from './api';

/** La música pasa por el micrófono: los filtros pensados para voz la cortan. */
export const micOptions = (music: boolean) => ({ echoCancellation: !music, noiseSuppression: !music, autoGainControl: !music });
/** El profesor transmite en 720p, o en 360p si la clase ahorra datos. Los alumnos, siempre en 360p. */
export const camOptions = (teacher: boolean, saver = false) => ({ resolution: (teacher && !saver ? VideoPresets.h720 : VideoPresets.h360).resolution });

export interface Session {
  entry: LiveEntryDto;
  stage: Room;
  cams: Room | null;
  /** Sala donde cada quien publica su cámara. */
  own: Room;
  /** Diferencia entre la hora del servidor y la del dispositivo. */
  skew: number;
}

/** Conecta a las salas que dio la API. En una clase grupal, la cámara del alumno va a una sala de la que solo recibe el profesor. */
export async function connect(entry: LiveEntryDto, video: LocalVideoTrack | null, audio: LocalAudioTrack | null): Promise<Session> {
  const teacher = entry.role === 'TEACHER';
  const saver = entry.videoSaver;
  const skew = Date.parse(entry.now) - Date.now();
  const make = () => new Room({
    // Solo se descarga lo que está a la vista, y al tamaño en que se ve.
    adaptiveStream: true, dynacast: true,
    publishDefaults: { audioPreset: AudioPresets.music, dtx: false, videoSimulcastLayers: teacher && !saver ? [VideoPresets.h180, VideoPresets.h360] : [VideoPresets.h180] },
    videoCaptureDefaults: camOptions(teacher, saver),
  });
  const stage = make();
  const cams = entry.cams ? make() : null;
  const own = !teacher && cams ? cams : stage;
  try {
    // LiveKit cobra por conexión: un alumno entra a la sala de cámaras recién cuando prende la suya.
    await Promise.all([stage.connect(entry.url, entry.stage), (teacher || video) && cams?.connect(entry.url, entry.cams!)]);
    if (video) await own.localParticipant.publishTrack(video, { source: Track.Source.Camera });
    if (audio) await stage.localParticipant.publishTrack(audio, { source: Track.Source.Microphone });
  } catch (e) {
    await Promise.all([stage.disconnect(), cams?.disconnect()]);
    throw e;
  }
  return { entry, stage, cams, own, skew };
}

/** Prende o apaga la propia cámara. El permiso de entrada dura poco: si todavía no está en esa sala, pide otro. */
export async function setCamera(s: Session, on: boolean): Promise<void> {
  if (on && s.own.state === ConnectionState.Disconnected) {
    const fresh = await api<LiveEntryDto>(`/live/${s.entry.id}/enter`, {});
    await s.own.connect(fresh.url, fresh.cams!);
  }
  await s.own.localParticipant.setCameraEnabled(on);
}

export const leave = (s: Session) => Promise.all([s.stage.disconnect(), s.cams?.disconnect()]);

const CHANGES = [
  RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackPublished, RoomEvent.TrackUnpublished,
  RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.LocalTrackPublished, RoomEvent.LocalTrackUnpublished, RoomEvent.ParticipantAttributesChanged, RoomEvent.ParticipantPermissionsChanged,
  RoomEvent.RoomMetadataChanged, RoomEvent.ConnectionStateChanged, RoomEvent.AudioPlaybackStatusChanged, RoomEvent.ActiveSpeakersChanged,
] as const;

/** Vuelve a dibujar cuando cambia algo en las salas. El estado vive en LiveKit: acá no se copia. */
export function useRooms(s: Session, handlers: { message: (m: LiveMessage) => void; over: (reason?: DisconnectReason) => void }) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const on = useRef(handlers);
  useEffect(() => { on.current = handlers; });
  useEffect(() => {
    const rooms = s.cams ? [s.stage, s.cams] : [s.stage];
    const change = () => redraw();
    const over = (reason?: DisconnectReason) => on.current.over(reason);
    // Los mensajes los manda solo la API: si vinieran de un participante, no se muestran.
    const data = (payload: Uint8Array, from?: Participant) => { if (!from) on.current.message(JSON.parse(new TextDecoder().decode(payload)) as LiveMessage); };
    for (const r of rooms) {
      for (const e of CHANGES) r.on(e, change);
      r.on(RoomEvent.Disconnected, over);
    }
    s.stage.on(RoomEvent.DataReceived, data);
    redraw();
    return () => {
      for (const r of rooms) {
        for (const e of CHANGES) r.off(e, change);
        r.off(RoomEvent.Disconnected, over);
      }
      s.stage.off(RoomEvent.DataReceived, data);
    };
  }, [s]);
}

/** La imagen de alguien, o undefined si la tiene apagada. */
export const picture = (p: Participant | undefined, source = Track.Source.Camera) => {
  const pub = p?.getTrackPublication(source);
  return pub && !pub.isMuted ? pub.videoTrack : undefined;
};
export const isOn = (p: Participant, source: Track.Source) => {
  const pub = p.getTrackPublication(source);
  return !!pub && !pub.isMuted;
};
export const teacherOf = (room: Room) => room.remoteParticipants.get(TEACHER_IDENTITY);
export const roomState = (room: Room): LiveRoomState => (room.metadata ? JSON.parse(room.metadata) as LiveRoomState : { timer: null });

export const deviceError = (e: unknown, what: 'la cámara' | 'el micrófono') => {
  if (e instanceof ApiError) return e.message;
  const name = (e as Error).name;
  if (name === 'NotAllowedError') return `El navegador no tiene permiso para usar ${what}. Habilitalo en los ajustes del sitio, junto a la dirección, y probá de nuevo.`;
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return `No encontramos ${what}. Revisá la conexión y probá de nuevo.`;
  if (name === 'NotReadableError') return `Otra aplicación está usando ${what}. Cerrala y probá de nuevo.`;
  return `No pudimos abrir ${what}. Probá de nuevo.`;
};
export const endText = (reason?: DisconnectReason) =>
  reason === DisconnectReason.DUPLICATE_IDENTITY ? 'Entraste a esta clase desde otro dispositivo o pestaña.'
    : reason === DisconnectReason.PARTICIPANT_REMOVED ? 'Ya no tenés lugar en esta clase.'
      : reason === DisconnectReason.ROOM_DELETED ? 'La sala se cerró.'
        : reason === DisconnectReason.CLIENT_INITIATED ? 'Saliste de la clase.' : 'Se cortó la conexión.';
