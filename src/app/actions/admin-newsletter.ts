"use server";

import { revalidatePath } from "next/cache";
import { sql } from "@/lib/db";
import { getSession } from "@/lib/session";
import { personalize } from "@/lib/personalize";
import {
  ensureScheduleColumns,
  sendOne,
  sendPost,
  sleep,
  SEND_DELAY_MS,
  type Sub,
} from "@/lib/newsletter-send";
import { isZone, zonedToUtc } from "@/lib/schedule-time";
import { ensureSubscriberNameColumn } from "@/lib/subscribers";
import { videoAccessUrl } from "@/lib/video-access";
import {
  addWelcomeVersion,
  deleteWelcomeVersion,
  getWelcomeMessage,
  saveWelcomeMessage,
  setWelcomeSentToExistingAt,
} from "@/lib/welcome";

export type PublishState = {
  ok: boolean;
  error?: string;
  recipients?: number;
  slug?: string;
  scheduledAt?: string;
  updated?: boolean;
  pending?: boolean;
};

// El panel puede tardar como mucho 60 s (maxDuration de /admin): se envía
// durante ~45 s y el resto lo termina el aviso periódico.
const SEND_BUDGET_MS = 45_000;

function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)+/g, "")
    .slice(0, 80);
}

/* Fecha y hora del formulario → instante UTC (o un error para enseñar). */
function readSchedule(formData: FormData): { when?: Date; error?: string } {
  const date = String(formData.get("scheduleDate") ?? "");
  const time = String(formData.get("scheduleTime") ?? "");
  const tz = String(formData.get("scheduleZone") ?? "Europe/Madrid");
  if (!date || !time) return { error: "Pon la fecha y la hora del envío." };
  if (!isZone(tz)) return { error: "Zona horaria no válida." };
  const when = zonedToUtc(date, time, tz);
  if (!when) return { error: "Fecha u hora no válidas." };
  if (when.getTime() < Date.now() + 60_000) {
    return { error: "Esa hora ya ha pasado (o es dentro de menos de un minuto). Elige una hora futura o «Enviar ahora»." };
  }
  if (when.getTime() > Date.now() + 366 * 24 * 3600_000) return { error: "Como mucho, un año desde hoy." };
  return { when };
}

export async function publishNewsletter(
  _prev: PublishState | null,
  formData: FormData,
): Promise<PublishState> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sesión expirada." };

  const title = String(formData.get("title") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();
  const coverImageUrl = String(formData.get("coverImageUrl") ?? "").trim() || null;
  // mode: "now" (enviar ya), "schedule" (programar) o "draft" (guardar sin enviar).
  // Formularios antiguos solo mandan la casilla «send».
  const rawMode = String(formData.get("mode") ?? (formData.get("send") === "on" ? "now" : "draft"));
  const mode = rawMode === "now" || rawMode === "schedule" ? rawMode : "draft";
  const editId = Number(formData.get("editId") ?? 0) || null;

  if (!title || !body) return { ok: false, error: "Título y contenido son obligatorios." };

  let scheduledAt: Date | null = null;
  if (mode === "schedule") {
    const r = readSchedule(formData);
    if (r.error) return { ok: false, error: r.error };
    scheduledAt = r.when!;
  }

  await ensureScheduleColumns();

  // Editar una publicación programada o borrador que aún no ha salido.
  if (editId) {
    const rows = await sql<{ id: number }[]>`
      UPDATE newsletter_posts
      SET title = ${title}, body = ${body}, cover_image_url = ${coverImageUrl},
          scheduled_at = ${scheduledAt}
      WHERE id = ${editId} AND sent_at IS NULL AND sending_started_at IS NULL
      RETURNING id
    `;
    if (rows.length === 0) {
      return { ok: false, error: "Esa publicación ya se ha enviado o se está enviando: no se puede cambiar." };
    }
    if (mode === "now") {
      const claimed = await sql<{ id: number }[]>`
        UPDATE newsletter_posts SET sending_started_at = now()
        WHERE id = ${editId} AND sent_at IS NULL AND sending_started_at IS NULL
        RETURNING id
      `;
      if (claimed.length === 0) return { ok: false, error: "Ya se está enviando." };
      // Lo que no dé tiempo a enviar aquí lo termina el aviso periódico.
      await sql`UPDATE newsletter_posts SET scheduled_at = COALESCE(scheduled_at, now()) WHERE id = ${editId}`;
      const r = await sendPost(editId, SEND_BUDGET_MS);
      revalidatePath("/admin");
      return { ok: true, recipients: r.recipients, updated: true, pending: !r.done };
    }
    revalidatePath("/admin");
    return { ok: true, updated: true, scheduledAt: scheduledAt?.toISOString() };
  }

  const baseSlug = slugify(title) || `post-${Date.now()}`;
  let slug = baseSlug;
  let suffix = 1;
  for (;;) {
    const conflict = await sql<{ count: number }[]>`
      SELECT COUNT(*)::int AS count FROM newsletter_posts WHERE slug = ${slug}
    `;
    if (conflict[0]?.count === 0) break;
    suffix++;
    slug = `${baseSlug}-${suffix}`;
  }

  // «Enviar ahora» = programada para ya: se guarda primero y se envía con
  // registro por destinatario, así un corte a medias lo termina el aviso periódico.
  const now = mode === "now";
  const inserted = await sql<{ id: number }[]>`
    INSERT INTO newsletter_posts
      (slug, title, body, cover_image_url, sent_at, recipients_count, scheduled_at, sending_started_at)
    VALUES (${slug}, ${title}, ${body}, ${coverImageUrl}, NULL, NULL,
            ${now ? new Date() : scheduledAt}, ${now ? new Date() : null})
    RETURNING id
  `;

  let recipients = 0;
  let pendingSend = false;
  if (now) {
    const r = await sendPost(inserted[0].id, SEND_BUDGET_MS);
    recipients = r.recipients;
    pendingSend = !r.done;
  }

  revalidatePath("/admin");
  return { ok: true, recipients, slug, scheduledAt: scheduledAt?.toISOString(), pending: pendingSend };
}

export type ScheduleActionState = { ok: boolean; error?: string };

/* «Cancelar envío» de una publicación programada: queda como borrador. */
export async function cancelScheduled(
  _prev: ScheduleActionState | null,
  formData: FormData,
): Promise<ScheduleActionState> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sesión expirada." };
  const id = Number(formData.get("id") ?? 0);
  if (!id) return { ok: false, error: "Falta la publicación." };
  await ensureScheduleColumns();
  const rows = await sql<{ id: number }[]>`
    UPDATE newsletter_posts SET scheduled_at = NULL
    WHERE id = ${id} AND sent_at IS NULL AND sending_started_at IS NULL
    RETURNING id
  `;
  if (rows.length === 0) return { ok: false, error: "Ya se ha enviado o se está enviando." };
  revalidatePath("/admin");
  return { ok: true };
}

export type WelcomeState = { ok: boolean; error?: string };

/* Guarda el mensaje de bienvenida. No envía nada: solo cambia lo que recibirán
   los próximos suscriptores. */
export async function saveWelcome(
  _prev: WelcomeState | null,
  formData: FormData,
): Promise<WelcomeState> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sesión expirada." };

  const subject = String(formData.get("title") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();

  if (!subject || !body) return { ok: false, error: "Asunto y contenido son obligatorios." };
  if (subject.length > 140) return { ok: false, error: "El asunto es demasiado largo (máx. 140 caracteres)." };
  if (body.length > 20000) return { ok: false, error: "El contenido es demasiado largo." };

  try {
    await saveWelcomeMessage({ subject, body });
  } catch (err) {
    console.error("[newsletter] no se pudo guardar la bienvenida", err);
    return { ok: false, error: "No se pudo guardar. Inténtalo de nuevo en unos minutos." };
  }

  revalidatePath("/admin");
  return { ok: true };
}

export type WelcomeBroadcastState = { ok: boolean; error?: string; recipients?: number };

/* Botón «Enviar a los suscriptores actuales»: manda el mensaje de bienvenida
   GUARDADO a todos los suscriptores activos de ahora. No crea publicación. */
export async function sendWelcomeToExisting(
  _prev: WelcomeBroadcastState | null,
  _formData: FormData,
): Promise<WelcomeBroadcastState> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sesión expirada." };

  const { subject, body } = await getWelcomeMessage();

  await ensureSubscriberNameColumn();
  const subs = await sql<(Sub & { name: string | null; last_name: string | null })[]>`
    SELECT email, unsubscribe_token, name, last_name
    FROM subscribers
    WHERE status = 'active' AND unsubscribe_token IS NOT NULL
  `;
  if (subs.length === 0) return { ok: false, error: "No hay suscriptores activos." };

  let recipients = 0;
  for (let i = 0; i < subs.length; i++) {
    if (i > 0) await sleep(SEND_DELAY_MS);
    const s = subs[i];
    const who = { name: s.name, lastName: s.last_name, videoUrl: videoAccessUrl(s.email) };
    if (await sendOne(s, personalize(subject, who), personalize(body, who), null)) recipients++;
  }

  if (recipients === 0) {
    return { ok: false, error: "No se pudo enviar a nadie. Inténtalo de nuevo en unos minutos." };
  }

  try {
    await setWelcomeSentToExistingAt(new Date().toISOString());
  } catch (err) {
    console.error("[newsletter] no se pudo registrar el envío de bienvenida", err);
  }

  revalidatePath("/admin");
  return { ok: true, recipients };
}

/* «Programar esta bienvenida»: el texto del editor pasa a ser la bienvenida
   desde el día y la hora elegidos. Hasta entonces sigue la actual. */
export async function scheduleWelcome(
  _prev: ScheduleActionState | null,
  formData: FormData,
): Promise<ScheduleActionState> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sesión expirada." };
  const subject = String(formData.get("title") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();
  if (!subject || !body) return { ok: false, error: "Asunto y contenido son obligatorios." };
  if (subject.length > 140) return { ok: false, error: "El asunto es demasiado largo (máx. 140 caracteres)." };
  if (body.length > 20000) return { ok: false, error: "El contenido es demasiado largo." };
  const r = readSchedule(formData);
  if (r.error) return { ok: false, error: r.error };
  try {
    await addWelcomeVersion({ startsAt: r.when!, subject, body });
  } catch (err) {
    console.error("[welcome] no se pudo programar", err);
    return { ok: false, error: "No se pudo programar. Inténtalo de nuevo en unos minutos." };
  }
  revalidatePath("/admin");
  return { ok: true };
}

export async function cancelWelcomeVersion(
  _prev: ScheduleActionState | null,
  formData: FormData,
): Promise<ScheduleActionState> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sesión expirada." };
  const id = Number(formData.get("id") ?? 0);
  if (!id || !(await deleteWelcomeVersion(id))) {
    return { ok: false, error: "Esa bienvenida ya está activa o ya no existe." };
  }
  revalidatePath("/admin");
  return { ok: true };
}

/*
 * Publicación que se quedó «Enviando» (el envío se cortó y no se puede saber a
 * quién llegó). «Reintentar» la vuelve a mandar a los que no consten como
 * enviados; «Pasar a borrador» la saca de la cola para editarla o programarla.
 */
export async function fixStuck(
  _prev: ScheduleActionState | null,
  formData: FormData,
): Promise<ScheduleActionState> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Sesión expirada." };
  const id = Number(formData.get("id") ?? 0);
  const what = String(formData.get("what") ?? "");
  if (!id) return { ok: false, error: "Falta la publicación." };
  await ensureScheduleColumns();
  if (what === "draft") {
    const rows = await sql<{ id: number }[]>`
      UPDATE newsletter_posts SET scheduled_at = NULL, sending_started_at = NULL
      WHERE id = ${id} AND sent_at IS NULL
        AND sending_started_at < now() - interval '3 minutes'
      RETURNING id
    `;
    if (rows.length === 0) return { ok: false, error: "Ahora mismo se está enviando o ya salió." };
    revalidatePath("/admin");
    return { ok: true };
  }
  const rows = await sql<{ id: number }[]>`
    UPDATE newsletter_posts
    SET sending_started_at = now(), delivery_log = true, scheduled_at = COALESCE(scheduled_at, now())
    WHERE id = ${id} AND sent_at IS NULL
      AND (sending_started_at IS NULL OR sending_started_at < now() - interval '3 minutes')
    RETURNING id
  `;
  if (rows.length === 0) return { ok: false, error: "Ahora mismo se está enviando o ya salió." };
  await sendPost(id, SEND_BUDGET_MS);
  revalidatePath("/admin");
  return { ok: true };
}
