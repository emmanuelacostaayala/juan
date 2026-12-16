import "server-only";

import { randomUUID } from "node:crypto";
import { sql } from "@/lib/db";

/* Imágenes del panel guardadas en la base de datos (respaldo cuando Vercel Blob falla). */
let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  ready ??= (async () => {
    await sql`
      CREATE TABLE IF NOT EXISTS uploaded_images (
        id TEXT PRIMARY KEY,
        content_type TEXT NOT NULL,
        data BYTEA NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `;
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

export async function saveImage(data: Buffer, contentType: string, ext: string): Promise<string> {
  await ensure();
  const id = `${randomUUID()}.${ext}`;
  await sql`INSERT INTO uploaded_images (id, content_type, data) VALUES (${id}, ${contentType}, ${data})`;
  return id;
}

export async function readImage(id: string): Promise<{ contentType: string; data: Buffer } | null> {
  await ensure();
  const rows = await sql<{ content_type: string; data: Buffer }[]>`
    SELECT content_type, data FROM uploaded_images WHERE id = ${id}
  `;
  return rows[0] ? { contentType: rows[0].content_type, data: rows[0].data } : null;
}
