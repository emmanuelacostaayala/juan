import "server-only";

import crypto from "node:crypto";
import { sql } from "@/lib/db";

// «Material JAR»: página privada (sin indexar) para pasarle a Juan Andrés el
// material listo para ver. Solo se abre con el enlace secreto /material/<token>.
// Cada «entrega» agrupa vídeos (guardados en Vercel Blob). La más nueva sale primero.

export type MaterialVideo = {
  titulo: string;
  url: string | null; // null = «Próximamente»
  nota?: string | null;
  duracion?: string | null;
};

export type MaterialEntrega = {
  id: number;
  titulo: string;
  fecha: string;
  serie: string | null;
  idea: string | null;
  nota: string | null;
  horizontal: boolean;
  videos: MaterialVideo[];
  created_at: Date;
};

let ensured = false;
async function ensureTables() {
  if (ensured) return;
  await sql`
    CREATE TABLE IF NOT EXISTS material_entregas (
      id SERIAL PRIMARY KEY,
      titulo TEXT NOT NULL,
      fecha TEXT NOT NULL DEFAULT '',
      serie TEXT,
      idea TEXT,
      nota TEXT,
      horizontal BOOLEAN NOT NULL DEFAULT false,
      videos JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS material_ajustes (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `;
  ensured = true;
}

/** Token secreto del enlace. Se crea la primera vez y no cambia (salvo que se regenere). */
export async function getMaterialToken(): Promise<string> {
  await ensureTables();
  const rows = await sql<{ value: string }[]>`SELECT value FROM material_ajustes WHERE key = 'token'`;
  if (rows[0]) return rows[0].value;
  const token = crypto.randomBytes(12).toString("base64url");
  await sql`INSERT INTO material_ajustes (key, value) VALUES ('token', ${token}) ON CONFLICT (key) DO NOTHING`;
  const again = await sql<{ value: string }[]>`SELECT value FROM material_ajustes WHERE key = 'token'`;
  return again[0]?.value ?? token;
}

export async function regenerateMaterialToken(): Promise<string> {
  await ensureTables();
  const token = crypto.randomBytes(12).toString("base64url");
  await sql`
    INSERT INTO material_ajustes (key, value) VALUES ('token', ${token})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
  `;
  return token;
}

export function tokensMatch(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export async function listEntregas(): Promise<MaterialEntrega[]> {
  await ensureTables();
  const rows = await sql<MaterialEntrega[]>`
    SELECT id, titulo, fecha, serie, idea, nota, horizontal, videos, created_at
    FROM material_entregas
    ORDER BY created_at DESC, id DESC
  `;
  return rows.map((r) => ({ ...r, videos: Array.isArray(r.videos) ? r.videos : [] }));
}

export async function createEntrega(e: {
  titulo: string;
  fecha: string;
  serie?: string | null;
  idea?: string | null;
  nota?: string | null;
  horizontal?: boolean;
}): Promise<number> {
  await ensureTables();
  const rows = await sql<{ id: number }[]>`
    INSERT INTO material_entregas (titulo, fecha, serie, idea, nota, horizontal)
    VALUES (${e.titulo}, ${e.fecha}, ${e.serie ?? null}, ${e.idea ?? null}, ${e.nota ?? null}, ${e.horizontal ?? false})
    RETURNING id
  `;
  return rows[0].id;
}

export async function updateEntrega(
  id: number,
  e: { titulo: string; fecha: string; serie: string | null; idea: string | null; nota: string | null; horizontal: boolean },
) {
  await ensureTables();
  await sql`
    UPDATE material_entregas
    SET titulo = ${e.titulo}, fecha = ${e.fecha}, serie = ${e.serie}, idea = ${e.idea},
        nota = ${e.nota}, horizontal = ${e.horizontal}
    WHERE id = ${id}
  `;
}

export async function setVideos(id: number, videos: MaterialVideo[]) {
  await ensureTables();
  await sql`UPDATE material_entregas SET videos = ${sql.json(videos)} WHERE id = ${id}`;
}

export async function deleteEntrega(id: number) {
  await ensureTables();
  await sql`DELETE FROM material_entregas WHERE id = ${id}`;
}

/** Código que Juan escribe para ver la página (opcional). null = sin código. */
export async function getMaterialPin(): Promise<string | null> {
  await ensureTables();
  const rows = await sql<{ value: string }[]>`SELECT value FROM material_ajustes WHERE key = 'pin'`;
  return rows[0]?.value || null;
}

export async function setMaterialPin(pin: string | null) {
  await ensureTables();
  if (!pin) {
    await sql`DELETE FROM material_ajustes WHERE key = 'pin'`;
    return;
  }
  await sql`
    INSERT INTO material_ajustes (key, value) VALUES ('pin', ${pin})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
  `;
}

/** Valor de la cookie de acceso: cambia si cambian el enlace o el código. */
export function paseMaterial(token: string, pin: string): string {
  return crypto.createHash("sha256").update(`material-jar:${token}:${pin}`).digest("base64url");
}

export const COOKIE_PASE = "material_pase";

/** Si no hay código, crea uno de 6 cifras (fácil de escribir en el móvil). */
export async function ensureMaterialPin(): Promise<string> {
  const actual = await getMaterialPin();
  if (actual) return actual;
  const nuevo = String(crypto.randomInt(100000, 1000000));
  await sql`INSERT INTO material_ajustes (key, value) VALUES ('pin', ${nuevo}) ON CONFLICT (key) DO NOTHING`;
  return (await getMaterialPin()) ?? nuevo;
}
