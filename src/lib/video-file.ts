import "server-only";

import { sql } from "@/lib/db";

/*
 * Archivo del vídeo exclusivo subido desde el panel (/admin/video) a Vercel Blob.
 * Se sube en trozos de ~3,5 MB (como las fotos, por el límite de Vercel) y aquí se
 * guarda la lista de trozos. Las direcciones NUNCA se enseñan en la web:
 * /video/archivo junta los trozos por detrás y solo sirve a quien tiene acceso.
 */

const KEY_PARTS = "exclusive_video_parts";
const KEY_NAME = "exclusive_video_file_name";

export type VideoPart = { url: string; size: number };
export type VideoFile = { parts: VideoPart[]; size: number; type: string; name: string; updatedAt: string };

async function ensureTable(): Promise<void> {
  await sql`
    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
}

export async function getVideoFile(): Promise<VideoFile | null> {
  try {
    const rows = await sql<{ key: string; value: string; updated_at: Date }[]>`
      SELECT key, value, updated_at FROM site_settings WHERE key IN (${KEY_PARTS}, ${KEY_NAME})
    `;
    const row = rows.find((r) => r.key === KEY_PARTS);
    if (!row?.value) return null;
    const data = JSON.parse(row.value) as { parts: VideoPart[]; type?: string };
    if (!data.parts?.length) return null;
    return {
      parts: data.parts,
      size: data.parts.reduce((a, p) => a + p.size, 0),
      type: data.type || "video/mp4",
      name: rows.find((r) => r.key === KEY_NAME)?.value ?? "vídeo",
      updatedAt: row.updated_at.toISOString(),
    };
  } catch {
    return null;
  }
}

export async function saveVideoFile(parts: VideoPart[], type: string, name: string): Promise<void> {
  await ensureTable();
  const value = JSON.stringify({ parts, type });
  await sql`
    INSERT INTO site_settings (key, value, updated_at)
    VALUES (${KEY_PARTS}, ${value}, now()), (${KEY_NAME}, ${name}, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
  `;
}
