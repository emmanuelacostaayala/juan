import "server-only";

import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { sql } from "@/lib/db";
import { ensureDeliveries, ensureScheduleColumns } from "@/lib/newsletter-send";
import { bouncedAddresses } from "@/lib/bounce-parse";

/*
 * Correos devueltos (31-dic-2026, Marta: «verificar si se manda a todos»). Que Zoho
 * acepte un correo no significa que llegue: si el buzón lo rechaza, Zoho deja un aviso
 * en la bandeja de marketing@. Aquí se leen SOLO esos avisos automáticos
 * (mailer-daemon / postmaster), sin marcarlos ni borrarlos, durante los 3 días
 * siguientes a cada envío. Si el buzón no se puede leer, la news sale igual y el
 * seguimiento dice que no se han podido revisar las devoluciones.
 */

const KEY = "newsletter_bounce_check";
const SENDERS = ["mailer-daemon", "postmaster"];

let ready: Promise<void> | null = null;
export function ensureBounces(): Promise<void> {
  ready ??= (async () => {
    await sql`
      CREATE TABLE IF NOT EXISTS newsletter_bounces (
        post_id INTEGER NOT NULL,
        email TEXT NOT NULL,
        reason TEXT NOT NULL,
        bounced_at TIMESTAMPTZ NOT NULL,
        PRIMARY KEY (post_id, email)
      )
    `;
    await sql`
      CREATE TABLE IF NOT EXISTS site_settings (
        key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `;
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

/* Última revisión que salió bien; null si nunca. */
export async function lastBounceCheck(): Promise<Date | null> {
  await ensureBounces();
  const rows = await sql<{ updated_at: Date }[]>`SELECT updated_at FROM site_settings WHERE key = ${KEY}`;
  return rows[0]?.updated_at ?? null;
}

async function readNotices(since: Date): Promise<{ at: Date; text: string }[]> {
  const client = new ImapFlow({
    host: process.env.IMAP_HOST ?? (process.env.SMTP_HOST ?? "smtp.zoho.com").replace(/^smtp/, "imap"),
    port: Number(process.env.IMAP_PORT ?? 993),
    secure: process.env.IMAP_SECURE !== "false",
    auth: { user: process.env.SMTP_USER ?? "", pass: process.env.SMTP_PASSWORD ?? "" },
    logger: false,
    connectionTimeout: 8_000,
    greetingTimeout: 8_000,
    socketTimeout: 15_000,
  });
  // Sin esto, un corte de conexión tiraría toda la función.
  client.on("error", (err) => console.error("[bounces] imap", err));
  await client.connect();
  try {
    const out: { at: Date; text: string }[] = [];
    // Solo lectura: no cambia qué correos aparecen como leídos.
    await client.mailboxOpen("INBOX", { readOnly: true });
    const uids = new Set<number>();
    for (const from of SENDERS) {
      const found = await client.search({ since, from }, { uid: true });
      for (const uid of found || []) uids.add(uid);
    }
    if (uids.size === 0) return out;
    for await (const m of client.fetch([...uids].slice(-100), { source: true, internalDate: true }, { uid: true })) {
      if (!m.source) continue;
      const mail = await simpleParser(m.source);
      const status = mail.attachments
        .filter((a) => a.contentType === "message/delivery-status")
        .map((a) => a.content.toString("utf8"));
      out.push({
        at: new Date(m.internalDate ?? mail.date ?? Date.now()),
        text: [mail.subject ?? "", mail.text ?? "", ...status].join("\n"),
      });
    }
    return out;
  } finally {
    await client.logout().catch(() => client.close());
  }
}

/* Devuelve «ok», «nada» (ningún envío reciente) o «no disponible: motivo». */
export async function checkBounces(): Promise<string> {
  try {
    await ensureScheduleColumns();
    await ensureDeliveries();
    await ensureBounces();
    const posts = await sql<{ id: number; start: Date }[]>`
      SELECT p.id, MIN(d.sent_at) AS start
      FROM newsletter_posts p JOIN newsletter_deliveries d ON d.post_id = p.id
      WHERE p.sent_at IS NULL OR p.sent_at > now() - interval '3 days'
      GROUP BY p.id ORDER BY start DESC
    `;
    if (posts.length === 0) return "nada";
    const notices = await readNotices(posts[posts.length - 1].start);
    for (const n of notices) {
      // El aviso es de la última news que ya había empezado a salir.
      const post = posts.find((p) => p.start <= n.at);
      if (!post) continue;
      for (const b of bouncedAddresses(n.text)) {
        await sql`
          INSERT INTO newsletter_bounces (post_id, email, reason, bounced_at)
          SELECT post_id, email, ${b.reason}, ${n.at} FROM newsletter_deliveries
          WHERE post_id = ${post.id} AND email = ${b.email} AND ok AND sent_at <= ${n.at}
          ON CONFLICT (post_id, email) DO NOTHING
        `;
      }
    }
    await sql`
      INSERT INTO site_settings (key, value) VALUES (${KEY}, 'ok')
      ON CONFLICT (key) DO UPDATE SET updated_at = now()
    `;
    return "ok";
  } catch (err) {
    console.error("[bounces] no se pudieron revisar", err);
    const e = err as { authenticationFailed?: boolean; responseText?: string; code?: string };
    // Solo el tipo de fallo, sin datos de la cuenta.
    if (/enable imap|imap.*(disabled|not enabled)/i.test(e.responseText ?? "")) return "no disponible: IMAP desactivado en Zoho";
    if (e.authenticationFailed) return "no disponible: Zoho no acepta la clave";
    return `no disponible: ${/^[A-Za-z_]{2,40}$/.test(e.code ?? "") ? e.code : "error"}`;
  }
}
