import "server-only";

import { sql } from "@/lib/db";

// Contenido de la web editable desde el «Modo edición» (/?editar=1).
// Cada texto o imagen editable tiene una clave (p. ej. "hero.cita") y aquí
// se guarda solo lo que se ha cambiado: lo demás sale del texto por defecto
// que está escrito en el propio componente.

let ensured = false;
async function ensureTables() {
  if (ensured) return;
  await sql`
    CREATE TABLE IF NOT EXISTS site_content (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  // Historial: cada cambio guarda el valor anterior para poder deshacer.
  await sql`
    CREATE TABLE IF NOT EXISTS site_content_history (
      id SERIAL PRIMARY KEY,
      key TEXT NOT NULL,
      old_value TEXT,
      new_value TEXT,
      changed_by TEXT,
      changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  ensured = true;
}

export async function getSiteContent(): Promise<Record<string, string>> {
  if (!process.env.DATABASE_URL) return {};
  try {
    await ensureTables();
    const rows = await sql<{ key: string; value: string }[]>`
      SELECT key, value FROM site_content
    `;
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  } catch (err) {
    console.error("[content] no se pudo leer site_content", err);
    return {};
  }
}

export async function saveSiteContent(
  changes: Record<string, string | null>,
  by: string,
) {
  await ensureTables();
  await sql.begin(async (tx) => {
    for (const [key, value] of Object.entries(changes)) {
      const prev = await tx<{ value: string }[]>`
        SELECT value FROM site_content WHERE key = ${key}
      `;
      const old = prev[0]?.value ?? null;
      if (old === value) continue;
      if (value === null) {
        await tx`DELETE FROM site_content WHERE key = ${key}`;
      } else {
        await tx`
          INSERT INTO site_content (key, value, updated_by, updated_at)
          VALUES (${key}, ${value}, ${by}, now())
          ON CONFLICT (key) DO UPDATE
            SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()
        `;
      }
      await tx`
        INSERT INTO site_content_history (key, old_value, new_value, changed_by)
        VALUES (${key}, ${old}, ${value}, ${by})
      `;
    }
  });
}
