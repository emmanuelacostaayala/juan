import "server-only";

import { sql } from "@/lib/db";
import { mailer, FROM, CONTACT_INBOX } from "@/lib/mail";
import { renderNewsletterEmail } from "@/lib/newsletter-template";
import { personalize } from "@/lib/personalize";
import { ensureSubscriberNameColumn } from "@/lib/subscribers";
import { videoAccessUrl } from "@/lib/video-access";

/*
 * Envío de la newsletter a todos los suscriptores activos, ahora o programado.
 * Cada correo se personaliza: {nombre}, {apellidos} y {enlace_video} (enlace
 * personal al vídeo exclusivo).
 */

export const SITE = "https://juanandresromero.es";
// Zoho free SMTP is rate-limited (50–500/h dynamic). Pace sends to keep us
// well under the floor; for lists >100 we should switch to a transactional
// email service (Resend/Postmark/SES) or Zoho Campaigns.
export const SEND_DELAY_MS = 250;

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
): Promise<boolean> {
  const url = unsubUrl(sub.unsubscribe_token);
  const { html, text } = renderNewsletterEmail({
    title,
    body,
    unsubscribeUrl: url,
    coverImageUrl,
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
        ADD COLUMN IF NOT EXISTS sending_started_at TIMESTAMPTZ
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

/* Manda la publicación a todos los activos (personalizada) y una copia a info@.
   Devuelve cuántos correos salieron bien. */
export async function sendToAll(
  title: string,
  body: string,
  coverImageUrl: string | null,
): Promise<number> {
  await ensureSubscriberNameColumn();
  const subs = await sql<(Sub & { name: string | null; last_name: string | null })[]>`
    SELECT email, unsubscribe_token, name, last_name
    FROM subscribers
    WHERE status = 'active' AND unsubscribe_token IS NOT NULL
  `;

  let recipients = 0;
  // Sequential with small delay — gentle on Zoho's rate limit and on
  // spam-pattern detectors. Sleep BEFORE each send except the first.
  for (let i = 0; i < subs.length; i++) {
    if (i > 0) await sleep(SEND_DELAY_MS);
    const s = subs[i];
    const who = { name: s.name, lastName: s.last_name, videoUrl: videoAccessUrl(s.email) };
    if (await sendOne(s, personalize(title, who), personalize(body, who), coverImageUrl)) recipients++;
  }

  // Internal preview copy to info@ — uses a sentinel token so the
  // unsubscribe link in the preview won't unsubscribe a real subscriber.
  const generic = { name: null, lastName: null, videoUrl: null };
  const { html: previewHtml, text: previewText } = renderNewsletterEmail({
    title: personalize(title, generic),
    body: personalize(body, generic),
    unsubscribeUrl: `${SITE}/unsubscribe`,
    coverImageUrl,
    isPreview: true,
    recipientsCount: recipients,
  });
  try {
    await mailer.sendMail({
      from: FROM,
      to: CONTACT_INBOX,
      subject: `[Copia] ${personalize(title, generic)}`,
      html: previewHtml,
      text: previewText,
    });
  } catch (err) {
    console.error("[newsletter] preview copy failed", err);
  }

  return recipients;
}

type DuePost = { id: number; title: string; body: string; cover_image_url: string | null };

/*
 * Envía las publicaciones programadas cuya hora ya ha llegado. La llama el
 * aviso periódico (/api/cron/newsletter). Cada publicación se «reserva» antes
 * de enviar (sending_started_at), así nunca sale dos veces aunque lleguen dos
 * avisos a la vez. Solo puede enviar lo que el panel dejó programado.
 */
export async function sendDueScheduled(): Promise<{ id: number; recipients: number }[]> {
  await ensureScheduleColumns();
  const done: { id: number; recipients: number }[] = [];
  for (;;) {
    const claimed = await sql<DuePost[]>`
      UPDATE newsletter_posts
      SET sending_started_at = now()
      WHERE id = (
        SELECT id FROM newsletter_posts
        WHERE sent_at IS NULL
          AND sending_started_at IS NULL
          AND scheduled_at IS NOT NULL
          AND scheduled_at <= now()
        ORDER BY scheduled_at
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, title, body, cover_image_url
    `;
    const post = claimed[0];
    if (!post) break;
    const recipients = await sendToAll(post.title, post.body, post.cover_image_url);
    await sql`
      UPDATE newsletter_posts
      SET sent_at = now(), recipients_count = ${recipients}
      WHERE id = ${post.id}
    `;
    done.push({ id: post.id, recipients });
  }
  return done;
}
