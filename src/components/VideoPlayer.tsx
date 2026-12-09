"use client";

import { trackVideo } from "@/lib/video-track";

/* Reproductor del vídeo propio (archivo de la web o de R2): sin botón de descarga ni menú del botón derecho. */
export default function VideoPlayer({ src, title, poster, track }: { src: string; title: string; poster?: string | null; track?: boolean }) {
  return (
    <video
      src={src}
      title={title}
      poster={poster ?? undefined}
      controls
      playsInline
      preload="metadata"
      controlsList="nodownload noplaybackrate"
      disablePictureInPicture
      onContextMenu={(e) => e.preventDefault()}
      onPlay={track ? () => trackVideo("play") : undefined}
      onEnded={track ? () => trackVideo("complete") : undefined}
      onTimeUpdate={track ? (e) => { const v = e.currentTarget; if (v.duration && v.currentTime / v.duration >= 0.9) trackVideo("complete"); } : undefined}
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", background: "#000" }}
    />
  );
}
