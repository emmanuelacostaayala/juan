"use client";

/* Reproductor del vídeo propio (archivo de la web o de R2): sin botón de descarga ni menú del botón derecho. */
export default function VideoPlayer({ src, title, poster }: { src: string; title: string; poster?: string | null }) {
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
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", background: "#000" }}
    />
  );
}
