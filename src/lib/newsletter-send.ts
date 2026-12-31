import "server-only";

import { sql } from "@/lib/db";
import { mailer, FROM, CONTACT_INBOX } from "@/lib/mail";
import { renderNewsletterEmail } from "@/lib/newsletter-template";
import { personalize } from "@/lib/personalize";
import { ensureSubscriberNameColumn } from "@/lib/subscribers";
import { videoAccessUrl } from "@/lib/video-access";
import { ensureNewsletterStats, newTracking, type Tracking } from "@/lib/newsletter-stats";

/*
 * Envío de la newsletter a todos los suscriptores activos, ahora o programado.
 * Cada correo se personaliza: {nombre}, {apellidos} y {enlace_video} (enlace
 * personal al vídeo exclusivo).
 */

export const SITE = "https://juanandresromero.es";
// Zoho free SMTP is rate-limited (50–500/h dynamic). Pace sends to keep us
// well under the floor; for lists >100 we should switch to a transactional
// email service (Resend/Postmark/SES) or Zoho Campaigns.
// 2 s entre correos: los envíos en ráfaga de un dominio nuevo van a spam con más facilidad.
export const SEND_DELAY_MS = 2000;

// 31-dic-2026: Zoho bloqueó marketing@ por enviar 50 correos en dos minutos. La
// newsletter sale por tandas; el aviso periódico (cada 15 min) sigue con el resto.
const BATCH_MAX = 10;
const BATCH_WINDOW_MINUTES = 14;

export function sleep(ms: number) {
  return new Promise<void>((res) => setTimeout(res, ms));
}

function unsubUrl(token: string) {
  return `${SITE}/unsubscribe?t=${encodeURIComponent(token)}`;
}
function unsubPostUrl(token: string) {
  return `${SITE}/api/unsubscribe?t=${encodeURIComponent(token)}`;
}

export type Sub = { email: string; unsubscribe_token: string };

export async function sendOne(
  sub: Sub,
  title: string,
  body: string,
  coverImageUrl: string | null,
  tracking?: Tracking,
  onError?: (reason: string) => void,
): Promise<boolean> {
  const url = unsubUrl(sub.unsubscribe_token);
  const { html, text } = renderNewsletterEmail({
    title,
    body,
    unsubscribeUrl: url,
    coverImageUrl,
    tracking,
  });
  try {
    await mailer.sendMail({
      from: FROM,
      to: sub.email,
      subject: title,
      html,
      text,
      headers: {
        "List-Unsubscribe": `<${unsubPostUrl(sub.unsubscribe_token)}>, <${url}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        "X-Auto-Response-Suppress": "All",
        Precedence: "bulk",
      },
    });
    return true;
  } catch (err) {
    console.error("[newsletter] send failed for", sub.email, err);
    onError?.(String((err as Error)?.message ?? err).slice(0, 300));
    return false;
  }
}

/* Columnas de la newsletter programada (9-dic-2026). También en schema.sql. */
let scheduleReady: Promise<void> | null = null;
export function ensureScheduleColumns(): Promise<void> {
  if (!scheduleReady) {
    const p: Promise<void> = sql`
      ALTER TABLE newsletter_posts
        ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS sending_started_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS delivery_log BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS missing_count INTEGER
    `
      .then(() => undefined)
      .catch((err) => {
        scheduleReady = null;
        throw err;
      });
    scheduleReady = p;
    return p;
  }
  return scheduleReady;
}

/* Registro de a quién le ha llegado ya cada publicación (15-dic-2026). Si un
   envío se corta a medias (tiempo máximo de Vercel, fallo de Zoho…), el
   siguiente aviso sigue por donde iba y nadie la recibe dos veces. */
let deliveriesReady: Promise<void> | null = null;
export function ensureDeliveries(): Promise<void> {
  if (!deliveriesReady) {
    const p: Promise<void> = sql`
      CREATE TABLE IF NOT EXISTS newsletter_deliveries (
        post_id INTEGER NOT NULL,
        email TEXT NOT NULL,
        ok BOOLEAN NOT NULL,
        tries INTEGER NOT NULL DEFAULT 1,
        sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (post_id, email)
      )
    `
      .then(() => sql`ALTER TABLE newsletter_deliveries ADD COLUMN IF NOT EXISTS error TEXT`)
      .then(() => undefined)
      .catch((err) => {
        deliveriesReady = null;
        throw err;
      });
    deliveriesReady = p;
    return p;
  }
  return deliveriesReady;
}

// Un intento a medias se da por muerto si no avisa en este tiempo.
const STALE_SECONDS = 150;
// Cuántas veces se reintenta un correo que Zoho rechazó.
const MAX_TRIES = 3;

type PostRow = { id: number; title: string; body: string; cover_image_url: string | null };

/*
 * Envía (o sigue enviando) la publicación `postId`, que ya debe estar
 * reservada (sending_started_at). Para antes de `budgetMs` y deja la reserva
 * «caducada» para que el siguiente aviso continúe. Devuelve si ha terminado.
 */
export async function sendPost(postId: number, budgetMs: number): Promise<{ done: boolean; recipients: number }> {
  const started = Date.now();
  await ensureScheduleColumns();
  await ensureDeliveries();
  await ensureSubscriberNameColumn();

  const rows = await sql<PostRow[]>`
    SELECT id, title, body, cover_image_url FROM newsletter_posts WHERE id = ${postId}
  `;
  const post = rows[0];
  if (!post) return { done: true, recipients: 0 };
  // Desde aquí cada correo queda apuntado: se puede retomar sin repetir.
  await sql`UPDATE newsletter_posts SET delivery_log = true WHERE id = ${postId}`;
  // Si la medición falla, la newsletter sale igual, sin medir.
  const tracked = await ensureNewsletterStats()
    .then(() => sql`UPDATE newsletter_posts SET tracked = true WHERE id = ${postId}`)
    .then(() => true)
    .catch((err) => {
      console.error("[newsletter-stats] envío sin medición", err);
      return false;
    });

  const pending = await sql<(Sub & { name: string | null; last_name: string | null })[]>`
    SELECT s.email, s.unsubscribe_token, s.name, s.last_name
    FROM subscribers s
    LEFT JOIN newsletter_deliveries d ON d.post_id = ${postId} AND d.email = s.email
    WHERE s.status = 'active' AND s.unsubscribe_token IS NOT NULL
      AND (d.email IS NULL OR (d.ok = false AND d.tries < ${MAX_TRIES}))
    ORDER BY s.id
  `;

  const recent = await sql<{ n: number }[]>`
    SELECT COUNT(*)::int AS n FROM newsletter_deliveries
    WHERE sent_at > now() - make_interval(mins => ${BATCH_WINDOW_MINUTES})
  `;
  const allowed = Math.max(0, BATCH_MAX - (recent[0]?.n ?? 0));

  let finished = true;
  for (let i = 0; i < pending.length; i++) {
    if (i >= allowed || Date.now() - started > budgetMs) {
      finished = false;
      break;
    }
    if (i > 0) await sleep(SEND_DELAY_MS);
    const s = pending[i];
    const who = { name: s.name, lastName: s.last_name, videoUrl: videoAccessUrl(s.email) };
    let error: string | null = null;
    const ok = await sendOne(s, personalize(post.title, who), personalize(post.body, who), post.cover_image_url, tracked ? newTracking(postId) : undefined, (e) => { error = e; });
    await sql`
      INSERT INTO newsletter_deliveries (post_id, email, ok, error)
      VALUES (${postId}, ${s.email}, ${ok}, ${error})
      ON CONFLICT (post_id, email) DO UPDATE
        SET ok = EXCLUDED.ok, error = EXCLUDED.error, tries = newsletter_deliveries.tries + 1, sent_at = now()
    `;
    // Sigo vivo: renueva la reserva.
    if (i % 10 === 9) await sql`UPDATE newsletter_posts SET sending_started_at = now() WHERE id = ${postId}`;
  }

  const count = await sql<{ n: number }[]>`
    SELECT COUNT(*)::int AS n FROM newsletter_deliveries WHERE post_id = ${postId} AND ok
  `;
  const recipients = count[0]?.n ?? 0;

  // Antes de darla por enviada se comprueba que no falta nadie: los fallos se
  // reintentan en el siguiente aviso y quien se apuntó durante el envío también entra.
  if (finished) {
    const left = await sql<{ n: number }[]>`
      SELECT COUNT(*)::int AS n FROM subscribers s
      LEFT JOIN newsletter_deliveries d ON d.post_id = ${postId} AND d.email = s.email
      WHERE s.status = 'active' AND s.unsubscribe_token IS NOT NULL
        AND (d.email IS NULL OR (d.ok = false AND d.tries < ${MAX_TRIES}))
    `;
    if ((left[0]?.n ?? 0) > 0) finished = false;
  }

  if (!finished) {
    // Deja la reserva caducada: el siguiente aviso sigue desde aquí.
    await sql`
      UPDATE newsletter_posts
      SET sending_started_at = now() - make_interval(secs => ${STALE_SECONDS + 10}),
          recipients_count = ${recipients}
      WHERE id = ${postId}
    `;
    return { done: false, recipients };
  }

  await sql`
    UPDATE newsletter_posts SET sent_at = now(), recipients_count = ${recipients}, missing_count = (
      SELECT COUNT(*)::int FROM subscribers s
      LEFT JOIN newsletter_deliveries d ON d.post_id = ${postId} AND d.email = s.email
      WHERE s.status = 'active' AND COALESCE(d.ok, false) = false
    )
    WHERE id = ${postId} AND sent_at IS NULL
  `;
  await sendCopy(post, recipients);
  return { done: true, recipients };
}

/* Copia interna a info@ con un enlace de baja que no da de baja a nadie. */
async function sendCopy(post: PostRow, recipients: number) {
  const generic = { name: null, lastName: null, videoUrl: null };
  const { html, text } = renderNewsletterEmail({
    title: personalize(post.title, generic),
    body: personalize(post.body, generic),
    unsubscribeUrl: `${SITE}/unsubscribe`,
    coverImageUrl: post.cover_image_url,
    isPreview: true,
    recipientsCount: recipients,
  });
  try {
    await mailer.sendMail({
      from: FROM,
      to: CONTACT_INBOX,
      subject: `[Copia] ${personalize(post.title, generic)}`,
      html,
      text,
    });
  } catch (err) {
    console.error("[newsletter] preview copy failed", err);
  }
}

/*
 * Envía las publicaciones programadas cuya hora ya ha llegado, y sigue las que
 * se quedaron a medias. La llama el aviso periódico (/api/cron/newsletter).
 * Cada publicación se «reserva» antes de enviar (sending_started_at); una
 * reserva sin noticias en STALE_SECONDS se retoma, sin repetir a nadie.
 */
export async function sendDueScheduled(budgetMs = 240_000): Promise<{ id: number; recipients: number; done: boolean }[]> {
  const started = Date.now();
  await ensureScheduleColumns();
  const out: { id: number; recipients: number; done: boolean }[] = [];
  for (;;) {
    const left = budgetMs - (Date.now() - started);
    if (left < 10_000) break;
    const claimed = await sql<{ id: number }[]>`
      UPDATE newsletter_posts
      SET sending_started_at = now()
      WHERE id = (
        SELECT id FROM newsletter_posts
        WHERE sent_at IS NULL
          AND scheduled_at IS NOT NULL
          AND scheduled_at <= now()
          AND (sending_started_at IS NULL
               OR (delivery_log AND sending_started_at < now() - make_interval(secs => ${STALE_SECONDS})))
          AND id <> ALL(${out.map((o) => o.id).concat(0)}::int[])
        ORDER BY scheduled_at
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id
    `;
    const id = claimed[0]?.id;
    if (!id) break;
    const r = await sendPost(id, left - 5_000);
    out.push({ id, ...r });
    if (!r.done) break;
  }
  return out;
}

/* Estado sin datos personales para el aviso periódico: qué hay programado. */
export async function scheduleStatus() {
  await ensureScheduleColumns();
  return sql<{ id: number; scheduled_at: Date; sending_started_at: Date | null; recipients_count: number | null }[]>`
    SELECT id, scheduled_at, sending_started_at, recipients_count
    FROM newsletter_posts
    WHERE sent_at IS NULL AND scheduled_at IS NOT NULL
    ORDER BY scheduled_at
    LIMIT 20
  `;
}

/*
 * Arreglo puntual (15-dic-2026, lo pidió Marta): la newsletter «CLERHP en
 * 2016…» (id 4) se cortó el 11-dic a la 01:03 UTC. Según la carpeta Enviados de
 * Zoho, la recibieron todos los suscritos antes del 10-dic 15:00 UTC; faltan los
 * que se apuntaron después. Se apuntan los primeros como ya enviados y la
 * publicación se reprograma para el jueves 17-dic a las 08:00 de España, así
 * solo sale a quien no la tiene. Se hace una sola vez (site_settings).
 */
const FIX_KEY = "fix_news4_2026_12_15";
export async function fixNews4Once(): Promise<void> {
  await ensureScheduleColumns();
  await ensureDeliveries();
  await sql`
    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `;
  const done = await sql`SELECT 1 FROM site_settings WHERE key = ${FIX_KEY}`;
  if (done.length > 0) return;
  const post = await sql<{ id: number }[]>`
    SELECT id FROM newsletter_posts
    WHERE id = 4 AND sent_at IS NULL AND title LIKE 'CLERHP en 2016%'
  `;
  if (post.length === 1) {
    await sql`
      INSERT INTO newsletter_deliveries (post_id, email, ok, sent_at)
      SELECT 4, email, true, '2026-12-11T01:02:00Z'::timestamptz
      FROM subscribers
      WHERE created_at < '2026-12-10T15:00:00Z'::timestamptz
      ON CONFLICT (post_id, email) DO NOTHING
    `;
    await sql`
      UPDATE newsletter_posts
      SET scheduled_at = '2026-12-17T07:00:00Z'::timestamptz,
          sending_started_at = NULL, delivery_log = true
      WHERE id = 4 AND sent_at IS NULL
    `;
  }
  await sql`
    INSERT INTO site_settings (key, value) VALUES (${FIX_KEY}, ${new Date().toISOString()})
    ON CONFLICT (key) DO NOTHING
  `;
}

/* 16-dic, Marta cambia de idea: la del 10-dic NO se reenvía a los nuevos («que
   les llegue la del jueves y punto»). Se marca como enviada el 11-dic, que es
   cuando salió de verdad, con los destinatarios que constan. Una sola vez. */
const CANCEL_KEY = "fix_news4_cancel_2026_12_16";
export async function cancelNews4ResendOnce(): Promise<void> {
  await fixNews4Once();
  const done = await sql`SELECT 1 FROM site_settings WHERE key = ${CANCEL_KEY}`;
  if (done.length > 0) return;
  await sql`
    UPDATE newsletter_posts
    SET sent_at = '2026-12-11T01:03:00Z'::timestamptz,
        sending_started_at = COALESCE(sending_started_at, '2026-12-11T01:02:00Z'::timestamptz),
        recipients_count = (SELECT COUNT(*)::int FROM newsletter_deliveries WHERE post_id = 4 AND ok)
    WHERE id = 4 AND sent_at IS NULL AND title LIKE 'CLERHP en 2016%'
  `;
  await sql`
    INSERT INTO site_settings (key, value) VALUES (${CANCEL_KEY}, ${new Date().toISOString()})
    ON CONFLICT (key) DO NOTHING
  `;
}

/* Prueba de Marta (16-dic): un correo de prueba programado SOLO a la cuenta
   interna, enviado por el aviso automático (no a los suscriptores). Una vez. */
const TEST_KEY = "test_programada_2026_12_16";
const TEST_AT = new Date("2026-12-16T02:45:00Z");
export async function testScheduledOnce(): Promise<boolean> {
  if (Date.now() < TEST_AT.getTime()) return false;
  const claimed = await sql`
    INSERT INTO site_settings (key, value) VALUES (${TEST_KEY}, ${new Date().toISOString()})
    ON CONFLICT (key) DO NOTHING RETURNING key
  `;
  if (claimed.length === 0) return false;
  const when = new Date().toLocaleString("es-ES", { timeZone: "Europe/Madrid" });
  await mailer.sendMail({
    from: FROM,
    to: process.env.SMTP_USER || "marketing@juanandresromero.es",
    subject: "[Prueba] Envío programado de la newsletter",
    text: `Prueba del envío automático: programada para el 16-dic a las 03:45 (España), salió sola a las ${when} (España). Solo a esta cuenta; ningún suscriptor la ha recibido.`,
  });
  return true;
}
