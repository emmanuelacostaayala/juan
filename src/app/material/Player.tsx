"use client";

// Un solo vídeo sonando a la vez. «#t=0.1» hace que el móvil enseñe el primer fotograma.
export default function Player({ src, label }: { src: string; label: string }) {
  return (
    <video
      controls
      playsInline
      preload="metadata"
      controlsList="nodownload noplaybackrate"
      disablePictureInPicture
      aria-label={label}
      src={`${src}#t=0.1`}
      onPlay={(ev) => {
        document.querySelectorAll("video").forEach((o) => {
          if (o !== ev.currentTarget) o.pause();
        });
      }}
    />
  );
}
