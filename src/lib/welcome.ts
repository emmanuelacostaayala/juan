import "server-only";

import { sql } from "@/lib/db";

/*
 * Mensaje de bienvenida para nuevos suscriptores, editable desde /admin
 * (desplegable «Plantilla» → «Mensaje de bienvenida»). Se guarda en la tabla
 * site_settings; si aún no hay nada guardado se usa el texto por defecto.
 */

export type WelcomeMessage = { subject: string; body: string };

export const DEFAULT_WELCOME: WelcomeMessage = {
  subject: "Gracias por suscribirte",
  body: [
    "Hola, {nombre}:",
    "",
    "Gracias por suscribirte a la newsletter de Juan Andrés Romero. A partir de ahora recibirás en este correo cada nueva publicación.",
    "",
    "Si no te suscribiste tú, puedes darte de baja con el enlace que aparece al final de este mensaje.",
  ].join("\n"),
};

const KEY_SUBJECT = "welcome_subject";
const KEY_BODY = "welcome_body";

/* La tabla se crea sola la primera vez que se guarda (también está en schema.sql). */
async function ensureTable(): Promise<void> {
  await sql`
    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
}

export async function getWelcomeMessage(): Promise<WelcomeMessage> {
  try {
    await applyDueWelcomeVersions();
  } catch (err) {
    console.error("[welcome] no se pudo aplicar una bienvenida programada", err);
  }
  try {
    const rows = await sql<{ key: string; value: string }[]>`
      SELECT key, value FROM site_settings WHERE key IN (${KEY_SUBJECT}, ${KEY_BODY})
    `;
    const map = new Map(rows.map((r) => [r.key, r.value]));
    return {
      subject: map.get(KEY_SUBJECT)?.trim() || DEFAULT_WELCOME.subject,
      body: map.get(KEY_BODY)?.trim() || DEFAULT_WELCOME.body,
    };
  } catch {
    // Tabla aún no creada (nunca se ha guardado) o fallo puntual: texto por defecto.
    return DEFAULT_WELCOME;
  }
}

export async function saveWelcomeMessage(msg: WelcomeMessage): Promise<void> {
  await ensureTable();
  await sql`
    INSERT INTO site_settings (key, value, updated_at)
    VALUES (${KEY_SUBJECT}, ${msg.subject}, now()), (${KEY_BODY}, ${msg.body}, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
  `;
}

/* Fecha del último envío manual de la bienvenida a los suscriptores que ya
   estaban dados de alta (botón del panel). Sirve para no mandarlo dos veces sin
   darse cuenta. */
const KEY_SENT_EXISTING = "welcome_sent_existing_at";

export async function getWelcomeSentToExistingAt(): Promise<string | null> {
  try {
    const rows = await sql<{ value: string }[]>`
      SELECT value FROM site_settings WHERE key = ${KEY_SENT_EXISTING}
    `;
    return rows[0]?.value ?? null;
  } catch {
    return null;
  }
}

export async function setWelcomeSentToExistingAt(iso: string): Promise<void> {
  await ensureTable();
  await sql`
    INSERT INTO site_settings (key, value, updated_at)
    VALUES (${KEY_SENT_EXISTING}, ${iso}, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
  `;
}

/*
 * Bienvenida programada (9-dic-2026): «desde tal día y hora, la bienvenida es
 * esta». Cuando llega la hora, la versión pasa a ser la bienvenida guardada
 * (site_settings), igual que si se hubiera pulsado «Guardar» en ese momento.
 * Se aplica al leer la bienvenida y también desde /api/cron/newsletter.
 */

export type WelcomeVersion = { id: number; starts_at: Date; subject: string; body: string };

let scheduleTableReady: Promise<void> | null = null;
function ensureScheduleTable(): Promise<void> {
  if (!scheduleTableReady) {
    const p: Promise<void> = sql`
      CREATE TABLE IF NOT EXISTS welcome_schedule (
        id SERIAL PRIMARY KEY,
        starts_at TIMESTAMPTZ NOT NULL,
        subject TEXT NOT NULL,
        body TEXT NOT NULL,
        applied_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `
      .then(() => undefined)
      .catch((err) => {
        scheduleTableReady = null;
        throw err;
      });
    scheduleTableReady = p;
    return p;
  }
  return scheduleTableReady;
}

/* Pasa a «bienvenida actual» la última versión cuya hora ya llegó. */
export async function applyDueWelcomeVersions(): Promise<number> {
  await ensureScheduleTable();
  const due = await sql<WelcomeVersion[]>`
    UPDATE welcome_schedule SET applied_at = now()
    WHERE applied_at IS NULL AND starts_at <= now()
    RETURNING id, starts_at, subject, body
  `;
  if (due.length === 0) return 0;
  const latest = due.reduce((a, b) => (new Date(a.starts_at) > new Date(b.starts_at) ? a : b));
  await saveWelcomeMessage({ subject: latest.subject, body: latest.body });
  return due.length;
}

export async function listWelcomeVersions(): Promise<WelcomeVersion[]> {
  try {
    await ensureScheduleTable();
    return await sql<WelcomeVersion[]>`
      SELECT id, starts_at, subject, body FROM welcome_schedule
      WHERE applied_at IS NULL ORDER BY starts_at
    `;
  } catch {
    return [];
  }
}

export async function addWelcomeVersion(v: { startsAt: Date; subject: string; body: string }): Promise<void> {
  await ensureScheduleTable();
  await sql`
    INSERT INTO welcome_schedule (starts_at, subject, body)
    VALUES (${v.startsAt}, ${v.subject}, ${v.body})
  `;
}

export async function deleteWelcomeVersion(id: number): Promise<boolean> {
  await ensureScheduleTable();
  const rows = await sql`DELETE FROM welcome_schedule WHERE id = ${id} AND applied_at IS NULL RETURNING id`;
  return rows.length > 0;
}
