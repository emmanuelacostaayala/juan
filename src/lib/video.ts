/*
 * Vídeo exclusivo para suscriptores (juanandresromero.es/video).
 * Para cambiar de vídeo o pasarlo a Vimeo basta con tocar EXCLUSIVE_VIDEO:
 *   { provider: "vimeo", id: "123456789", hash: "abcdef" }   (hash: el «h=» del enlace, si lo hay)
 * Con Vimeo, en el vídeo: Privacidad → «Ocultar de Vimeo» e «Insertar solo en
 * dominios específicos» → juanandresromero.es. Así no se reproduce fuera de la web.
 */

export type ExclusiveVideo = (
  | { provider: "youtube"; id: string; title: string }
  | { provider: "vimeo"; id: string; hash?: string; title: string }
) & {
  /* Imagen propia para la página de acceso (si no, la miniatura de YouTube). */
  thumbnail?: string;
  /* true/nombre = usar el archivo subido en /admin/video (si lo hay) en vez de YouTube. */
  file?: string;
  /* true = reproducir el archivo de Cloudflare R2 (R2_VIDEO_KEY) en vez de YouTube/Vimeo. */
  useR2?: boolean;
};

/*
 * Calendario del vídeo exclusivo: cada vídeo se activa solo en su fecha «from»
 * (ISO con zona horaria). Se enseña el último cuya fecha ya ha pasado.
 */
const VIDEO_SCHEDULE: (ExclusiveVideo & { from: string })[] = [
  {
    from: "2025-01-01T00:00:00+01:00",
    provider: "youtube",
    id: "iYKmNjIFY7s",
    title: "Mesa redonda Investor Day · Bolsa Zone",
  },
  {
    // Newsletter del 10-dic-2026: se activa a las 00:00 (hora de España).
    from: "2026-12-09T22:00:00+01:00",
    provider: "youtube",
    id: "y52bscHKcfk", // respaldo en YouTube (oculto) si no hay archivo subido en /admin/video
    title: "El día del toque de campana · Bolsa de Madrid, 2016",
    thumbnail: "/video/campana-2016.jpg",
    file: "campana-2016.mp4",
  },
];

export function currentExclusiveVideo(now: Date = new Date()): ExclusiveVideo {
  const live = VIDEO_SCHEDULE.filter((v) => new Date(v.from).getTime() <= now.getTime());
  return live[live.length - 1] ?? VIDEO_SCHEDULE[0];
}

/* Vídeo activo en el momento de cargar el módulo; para la página usar currentExclusiveVideo(). */
export const EXCLUSIVE_VIDEO: ExclusiveVideo = currentExclusiveVideo();

export function embedUrl(v: ExclusiveVideo): string {
  if (v.provider === "youtube") {
    return `https://www.youtube-nocookie.com/embed/${v.id}?rel=0&modestbranding=1`;
  }
  const h = v.hash ? `h=${encodeURIComponent(v.hash)}&` : "";
  return `https://player.vimeo.com/video/${v.id}?${h}dnt=1&title=0&byline=0&portrait=0`;
}

export function thumbnailUrl(v: ExclusiveVideo): string | null {
  if (v.thumbnail) return v.thumbnail;
  return v.provider === "youtube" ? `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg` : null;
}
