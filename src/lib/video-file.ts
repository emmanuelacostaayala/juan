import "server-only";

import { sql } from "@/lib/db";

/*
 * Archivo del vídeo exclusivo subido desde el panel (/admin/video). Se sube en
 * trozos de 3 MB (por el límite de Vercel) que se guardan en la base de datos
 * (tabla video_chunks); aquí se guarda la lista de trozos. Las direcciones NUNCA se enseñan en la web:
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

export async function getVideoFile(retry = true): Promise<VideoFile | null> {
  try {
    const rows = await sql<{ key: string; value: string; updated_at: Date }[]>`
      SELECT key, value, updated_at FROM site_settings WHERE key IN (${KEY_PARTS}, ${KEY_NAME})
    `;
    const row = rows.find((r) => r.key === KEY_PARTS);
    if (!row?.value) return retry && (await recoverLastUpload()) ? getVideoFile(false) : null;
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

/* Trozos guardados en la base de datos: «db:<id>/<n>». */
let chunksReady: Promise<void> | null = null;
function ensureChunks(): Promise<void> {
  chunksReady ??= (async () => {
    await sql`
      CREATE TABLE IF NOT EXISTS video_chunks (
        upload_id TEXT NOT NULL,
        n INT NOT NULL,
        data BYTEA NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (upload_id, n)
      )
    `;
  })().catch((err) => {
    chunksReady = null;
    throw err;
  });
  return chunksReady;
}

export async function saveVideoChunk(id: string, n: number, data: Buffer): Promise<void> {
  await ensureChunks();
  await sql`
    INSERT INTO video_chunks (upload_id, n, data) VALUES (${id}, ${n}, ${data})
    ON CONFLICT (upload_id, n) DO UPDATE SET data = EXCLUDED.data, created_at = now()
  `;
}

/* Lee [from, from+len) de un trozo «db:<id>/<n>». */
export async function readVideoChunk(ref: string, from: number, len: number): Promise<Buffer | null> {
  const m = /^db:([a-z0-9-]+)\/(\d+)$/i.exec(ref);
  if (!m) return null;
  const rows = await sql<{ d: Buffer }[]>`
    SELECT substring(data FROM ${from + 1} FOR ${len}) AS d FROM video_chunks WHERE upload_id = ${m[1]} AND n = ${Number(m[2])}
  `;
  return rows[0]?.d ?? null;
}

/* Al subir otro vídeo, borra los trozos de los anteriores. */
export async function deleteOtherChunks(keepId: string): Promise<void> {
  await ensureChunks();
  await sql`DELETE FROM video_chunks WHERE upload_id <> ${keepId}`;
}

/*
 * Si no hay ningún vídeo guardado pero sí una subida que llegó entera y falló en
 * el último paso (apuntar la lista de trozos), la da por buena. Entera = trozos
 * seguidos desde el 0, todos de 3 MB menos el último, y el principio es un mp4.
 * Nunca sustituye a un vídeo ya guardado.
 */
const UPLOAD_CHUNK = 3 * 1024 * 1024;

async function recoverLastUpload(): Promise<boolean> {
  await ensureTable();
  await ensureChunks();
  const rows = await sql<{ upload_id: string; sizes: number[] }[]>`
    SELECT upload_id, array_agg(octet_length(data) ORDER BY n) AS sizes
    FROM video_chunks
    GROUP BY upload_id
    HAVING min(n) = 0 AND max(n) = count(*) - 1
    ORDER BY max(created_at) DESC
  `;
  for (const { upload_id, sizes } of rows) {
    const last = sizes.length - 1;
    if (!sizes.every((s, i) => (i < last ? s === UPLOAD_CHUNK : s > 0 && s < UPLOAD_CHUNK))) continue;
    const head = await readVideoChunk(`db:${upload_id}/0`, 4, 4);
    if (head?.toString("latin1") !== "ftyp") continue;
    const value = JSON.stringify({ parts: sizes.map((size, n) => ({ url: `db:${upload_id}/${n}`, size })), type: "video/mp4" });
    // DO NOTHING: si entretanto se ha guardado otro vídeo, manda ese.
    await sql`
      INSERT INTO site_settings (key, value, updated_at) VALUES (${KEY_PARTS}, ${value}, now())
      ON CONFLICT (key) DO NOTHING
    `;
    return true;
  }
  return false;
}
