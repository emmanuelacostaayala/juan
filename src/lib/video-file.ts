import "server-only";

import { sql } from "@/lib/db";

/*
 * Archivo del vídeo exclusivo subido desde el panel (/admin/video) a Vercel Blob.
 * La dirección del archivo se guarda en site_settings y NUNCA se enseña en la web:
 * /video/archivo lo sirve en trozos solo a quien tiene acceso (código por correo).
 */

const KEY_URL = "exclusive_video_file_url";
const KEY_NAME = "exclusive_video_file_name";

async function ensureTable(): Promise<void> {
  await sql`
    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
}

export type VideoFile = { url: string; name: string; updatedAt: string };

export async function getVideoFile(): Promise<VideoFile | null> {
  try {
    const rows = await sql<{ key: string; value: string; updated_at: Date }[]>`
      SELECT key, value, updated_at FROM site_settings WHERE key IN (${KEY_URL}, ${KEY_NAME})
    `;
    const url = rows.find((r) => r.key === KEY_URL);
    if (!url?.value) return null;
    return {
      url: url.value,
      name: rows.find((r) => r.key === KEY_NAME)?.value ?? "vídeo",
      updatedAt: url.updated_at.toISOString(),
    };
  } catch {
    return null;
  }
}

export async function saveVideoFile(url: string, name: string): Promise<void> {
  await ensureTable();
  await sql`
    INSERT INTO site_settings (key, value, updated_at)
    VALUES (${KEY_URL}, ${url}, now()), (${KEY_NAME}, ${name}, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
  `;
}
