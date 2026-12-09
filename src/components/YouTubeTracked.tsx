"use client";

import { useEffect, useRef, useState } from "react";
import { trackVideo } from "@/lib/video-track";

type YTPlayer = { getCurrentTime(): number; getDuration(): number; playVideo(): void; pauseVideo(): void };
type YTGlobal = { Player: new (el: HTMLIFrameElement, opts: Record<string, unknown>) => YTPlayer };
declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

/*
 * Respaldo con YouTube (oculto) cuando no hay archivo subido en /admin/video.
 * Sin controles de YouTube y con una capa encima: no se puede pulsar el logo, el
 * título ni el menú de YouTube, así que el enlace de YouTube no está a mano.
 * Cuenta cuándo se reproduce y cuándo se termina (estadísticas del panel).
 */
export default function YouTubeTracked({ src, title, poster }: { src: string; title: string; poster?: string | null }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const url = `${src}${src.includes("?") ? "&" : "?"}enablejsapi=1&controls=0&disablekb=1&fs=0&iv_load_policy=3&playsinline=1`;

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const attach = () => {
      if (!ref.current || !window.YT?.Player) return;
      const p = new window.YT.Player(ref.current, {
        events: {
          onStateChange: (e: { data: number }) => {
            setPlaying(e.data === 1);
            if (e.data === 1) {
              setStarted(true);
              trackVideo("play");
              clearInterval(timer);
              timer = setInterval(() => {
                const d = p.getDuration();
                if (d && p.getCurrentTime() / d >= 0.9) {
                  trackVideo("complete");
                  clearInterval(timer);
                }
              }, 2000);
            }
            if (e.data === 0) {
              trackVideo("complete");
              setStarted(false);
            }
          },
        },
      });
      player.current = p;
    };
    if (window.YT?.Player) attach();
    else {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prev?.();
        attach();
      };
      if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
        const s = document.createElement("script");
        s.src = "https://www.youtube.com/iframe_api";
        document.head.appendChild(s);
      }
    }
    return () => clearInterval(timer);
  }, []);

  const toggle = () => {
    const p = player.current;
    if (!p) return;
    if (playing) p.pauseVideo();
    else p.playVideo();
  };

  return (
    <div style={{ position: "absolute", inset: 0 }} onContextMenu={(e) => e.preventDefault()}>
      <iframe
        ref={ref}
        src={url}
        title={title}
        tabIndex={-1}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0, pointerEvents: "none" }}
        allow="autoplay; encrypted-media"
        referrerPolicy="strict-origin-when-cross-origin"
      />
      {/* Capa que tapa todo el reproductor de YouTube. */}
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pausar" : "Reproducir"}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", background: "transparent", border: 0, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", padding: 0 }}
      >
        {!started && poster && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={poster} alt="" style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }} />
        )}
        {!playing && (
          <span style={{ position: "relative", width: 84, height: 84, borderRadius: "50%", background: "rgba(255,255,255,0.92)", color: "#000", display: "flex", alignItems: "center", justifyContent: "center", paddingLeft: 4, boxShadow: "0 6px 30px rgba(0,0,0,0.35)" }}>
            <svg viewBox="0 0 24 24" width="34" height="34" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor" /></svg>
          </span>
        )}
      </button>
    </div>
  );
}
