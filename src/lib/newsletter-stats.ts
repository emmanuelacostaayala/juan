import "server-only";

import crypto from "node:crypto";
import { sql } from "@/lib/db";

/*
 * Medición de la newsletter (31-dic-2026, lo pidió Marta), SIN identificar a nadie:
 * a cada correo se le pone un código al azar que no se guarda junto al email, así
 * que se sabe cuántos lectores distintos hay, pero no quiénes son.
 * - open: se cargó la imagen invisible (aproximado: Apple la carga sola y muchos
 *   correos bloquean las imágenes)
 * - click: se pulsó un enlace del texto (el dato más fiable)
 */

const SECRET = process.env.ADMIN_SECRET ?? "dev-only-not-secure-change-me";
const SITE = "https://juanandresromero.es";

function sign(parts: string[]): string {
  return crypto.createHmac("sha256", SECRET).update(JSON.stringify(["nl", ...parts])).digest("hex").slice(0, 24);
}

function valid(sig: string, parts: string[]): boolean {
  const expected = sign(parts);
  if (sig.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
}

export type Tracking = { pixelUrl: string; wrapLink: (url: string) => string };

/* Imagen y enlaces medidos para UN correo. El código se crea aquí y no se guarda. */
export function newTracking(postId: number): Tracking {
  const p = String(postId);
  const r = crypto.randomBytes(9).toString("base64url");
  return {
    pixelUrl: `${SITE}/api/n/open?${new URLSearchParams({ p, r, s: sign(["open", p, r]) })}`,
    wrapLink: (u) => `${SITE}/api/n/click?${new URLSearchParams({ p, r, u, s: sign(["click", p, r, u]) })}`,
  };
}

let ready: Promise<void> | null = null;
export function ensureNewsletterStats(): Promise<void> {
  ready ??= (async () => {
    await sql`ALTER TABLE newsletter_posts ADD COLUMN IF NOT EXISTS tracked BOOLEAN NOT NULL DEFAULT false`;
    await sql`
      CREATE TABLE IF NOT EXISTS newsletter_events (
        post_id INTEGER NOT NULL,
        reader TEXT NOT NULL,
        kind TEXT NOT NULL,
        link TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (post_id, reader, kind, link)
      )
    `;
  })().catch((err) => {
    ready = null;
    throw err;
  });
  return ready;
}

async function log(postId: string, reader: string, kind: "open" | "click", link: string): Promise<void> {
  try {
    await ensureNewsletterStats();
    await sql`
      INSERT INTO newsletter_events (post_id, reader, kind, link)
      VALUES (${Number(postId)}, ${reader}, ${kind}, ${link})
      ON CONFLICT DO NOTHING
    `;
  } catch (err) {
    // La medición nunca debe romper un enlace del correo.
    console.error("[newsletter-stats] no se pudo guardar", err);
  }
}

/* Sin la parte «?…»: puede llevar el enlace personal del suscriptor. */
function linkLabel(url: string): string {
  const u = new URL(url);
  if (u.origin === SITE && u.pathname.startsWith("/video")) return "Vídeo exclusivo";
  return `${u.host.replace(/^www\./, "")}${u.pathname === "/" ? "" : u.pathname}`.slice(0, 200);
}

export async function logOpen(q: URLSearchParams): Promise<void> {
  const p = q.get("p") ?? "";
  const r = q.get("r") ?? "";
  if (valid(q.get("s") ?? "", ["open", p, r])) await log(p, r, "open", "");
}

/* Devuelve el destino solo si la firma es nuestra: así nadie puede usar la web
   para redirigir a otra página. */
export async function logClick(q: URLSearchParams): Promise<string | null> {
  const p = q.get("p") ?? "";
  const r = q.get("r") ?? "";
  const u = q.get("u") ?? "";
  if (!valid(q.get("s") ?? "", ["click", p, r, u])) return null;
  await log(p, r, "click", linkLabel(u));
  return u;
}

export type NewsletterStats = { opens: number; clicks: number; links: { link: string; n: number }[] };

/* Solo publicaciones medidas; las anteriores no aparecen. */
export async function getNewsletterStats(): Promise<Record<number, NewsletterStats>> {
  try {
    await ensureNewsletterStats();
    // Quien pulsa un enlace ha abierto el correo aunque tenga las imágenes bloqueadas.
    const totals = await sql<{ id: number; opens: number; clicks: number }[]>`
      SELECT p.id, COUNT(DISTINCT e.reader)::int AS opens,
             COUNT(DISTINCT e.reader) FILTER (WHERE e.kind = 'click')::int AS clicks
      FROM newsletter_posts p LEFT JOIN newsletter_events e ON e.post_id = p.id
      WHERE p.tracked GROUP BY p.id
    `;
    const links = await sql<{ id: number; link: string; n: number }[]>`
      SELECT post_id AS id, link, COUNT(*)::int AS n FROM newsletter_events
      WHERE kind = 'click' GROUP BY post_id, link ORDER BY n DESC, link
    `;
    const out: Record<number, NewsletterStats> = {};
    for (const t of totals) out[t.id] = { opens: t.opens, clicks: t.clicks, links: [] };
    for (const l of links) out[l.id]?.links.push({ link: l.link, n: l.n });
    return out;
  } catch (err) {
    console.error("[newsletter-stats] no se pudo leer", err);
    return {};
  }
}
