import "server-only";

import { sql } from "@/lib/db";

/*
 * Estadísticas del vídeo exclusivo (se ven en /admin/video):
 * - unlock: confirmó su correo con el código
 * - open: abrió la página del vídeo con acceso
 * - play: le dio a reproducir
 * - complete: lo vio hasta el final (o casi)
 * Una fila por evento; los totales «únicos» cuentan correos distintos.
 */

export type VideoEventKind = "unlock" | "open" | "play" | "complete";

let ready: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  ready ??= (async () => {
    await sql`
      CREATE TABLE IF NOT EXISTS video_events (
        id BIGSERIAL PRIMARY KEY,
        video_id TEXT NOT NULL,
        email TEXT NOT NULL,
        kind TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `;
    await sql`CREATE INDEX IF NOT EXISTS video_events_video_idx ON video_events (video_id, kind)`;
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

export async function logVideoEvent(email: string, videoId: string, kind: VideoEventKind): Promise<void> {
  try {
    await ensureTable();
    await sql`INSERT INTO video_events (video_id, email, kind) VALUES (${videoId}, ${email.toLowerCase()}, ${kind})`;
  } catch (err) {
    // Nunca romper la página por las estadísticas.
    console.error("[video-stats] no se pudo guardar", err);
  }
}

export type VideoStats = {
  totals: Record<VideoEventKind, { unique: number; total: number }>;
  byDay: { day: string; opens: number; plays: number; completes: number }[];
  viewers: { email: string; first: string; last: string; opens: number; played: boolean; completed: boolean }[];
};

const EMPTY: VideoStats = {
  totals: {
    unlock: { unique: 0, total: 0 },
    open: { unique: 0, total: 0 },
    play: { unique: 0, total: 0 },
    complete: { unique: 0, total: 0 },
  },
  byDay: [],
  viewers: [],
};

export async function getVideoStats(videoId: string): Promise<VideoStats> {
  try {
    await ensureTable();
    const totals = await sql<{ kind: VideoEventKind; unique: number; total: number }[]>`
      SELECT kind, COUNT(DISTINCT email)::int AS unique, COUNT(*)::int AS total
      FROM video_events WHERE video_id = ${videoId} GROUP BY kind
    `;
    const byDay = await sql<{ day: string; opens: number; plays: number; completes: number }[]>`
      SELECT to_char(created_at AT TIME ZONE 'Europe/Madrid', 'YYYY-MM-DD') AS day,
             COUNT(DISTINCT email) FILTER (WHERE kind = 'open')::int AS opens,
             COUNT(DISTINCT email) FILTER (WHERE kind = 'play')::int AS plays,
             COUNT(DISTINCT email) FILTER (WHERE kind = 'complete')::int AS completes
      FROM video_events WHERE video_id = ${videoId}
      GROUP BY 1 ORDER BY 1 DESC LIMIT 60
    `;
    const viewers = await sql<{ email: string; first: Date; last: Date; opens: number; played: boolean; completed: boolean }[]>`
      SELECT email, MIN(created_at) AS first, MAX(created_at) AS last,
             COUNT(*) FILTER (WHERE kind = 'open')::int AS opens,
             BOOL_OR(kind = 'play') AS played,
             BOOL_OR(kind = 'complete') AS completed
      FROM video_events WHERE video_id = ${videoId}
      GROUP BY email ORDER BY MAX(created_at) DESC LIMIT 300
    `;
    const t = { ...EMPTY.totals };
    for (const r of totals) t[r.kind] = { unique: r.unique, total: r.total };
    return {
      totals: t,
      byDay,
      viewers: viewers.map((v) => ({ ...v, first: v.first.toISOString(), last: v.last.toISOString() })),
    };
  } catch (err) {
    console.error("[video-stats] no se pudo leer", err);
    return EMPTY;
  }
}
