import "server-only";

import crypto from "node:crypto";
import { sql } from "@/lib/db";

/* Clave con la que EME lee el seguimiento de las news. Se crea en el panel, se enseña
   una sola vez y aquí solo se guarda su huella. Crear otra anula la anterior. */
const KEY = "eme_read_key_hash";
const hash = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

export async function createEmeKey(): Promise<string> {
  const key = `eme_${crypto.randomBytes(32).toString("base64url")}`;
  await sql`
    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  await sql`
    INSERT INTO site_settings (key, value) VALUES (${KEY}, ${hash(key)})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
  `;
  return key;
}

export async function validEmeKey(header: string | null): Promise<boolean> {
  const key = /^Bearer\s+(eme_[\w-]{43})$/.exec(header ?? "")?.[1];
  if (!key) return false;
  const rows = await sql<{ value: string }[]>`SELECT value FROM site_settings WHERE key = ${KEY}`;
  const saved = rows[0]?.value;
  const given = hash(key);
  return Boolean(saved) && saved.length === given.length && crypto.timingSafeEqual(Buffer.from(saved), Buffer.from(given));
}
