'use client';
import type { VideoPlaybackDto } from '@fm/domain';
import { useEffect, useEffectEvent, type ComponentProps, type RefObject } from 'react';

/** Reproduce un archivo o una lista HLS, que cambia de calidad según la conexión. onFail: no se puede seguir con este enlace. */
export function VideoPlayer({ ref, source, onFail, ...props }: Omit<ComponentProps<'video'>, 'ref' | 'src' | 'onError'> & { ref: RefObject<HTMLVideoElement | null>; source: VideoPlaybackDto; onFail: () => void }) {
  const failed = useEffectEvent(onFail);
  useEffect(() => {
    const { url, hls } = source;
    const el = ref.current!;
    let stop = false;
    let close = () => {};
    const direct = () => {
      const error = () => failed();
      el.addEventListener('error', error);
      el.src = url;
      close = () => { el.removeEventListener('error', error); el.removeAttribute('src'); el.load(); };
    };
    // En Safari y iPhone lo reproduce el sistema. En el resto hace falta hls.js, que se baja solo al abrir un video.
    if (!hls || (navigator.vendor.startsWith('Apple') && el.canPlayType('application/vnd.apple.mpegurl'))) direct();
    else {
      void import('hls.js').then(({ default: Hls }) => {
        if (stop) return;
        if (!Hls.isSupported()) return direct();
        // Sin esto baja 1080p aunque el video se vea chico.
        const player = new Hls({ capLevelToPlayerSize: true });
        let recovered = false;
        player.on(Hls.Events.ERROR, (_, e) => {
          if (!e.fatal) return;
          if (e.type === Hls.ErrorTypes.MEDIA_ERROR && !recovered) { recovered = true; player.recoverMediaError(); } else failed();
        });
        player.loadSource(url);
        player.attachMedia(el);
        close = () => player.destroy();
      }, () => { if (!stop) failed(); });
    }
    return () => { stop = true; close(); };
    // source y no url: un enlace renovado en el mismo segundo sale igual, y también tiene que recargar.
  }, [ref, source]);
  return <video ref={ref} className="player" controls playsInline preload="metadata" {...props} />;
}
