import "server-only";

import crypto from "node:crypto";
import { cookies } from "next/headers";
import { sql } from "@/lib/db";

/*
 * Acceso al vídeo exclusivo. Cada suscriptor tiene un enlace personal
 * (/video/acceso?t=…) que deja una cookie en su navegador. El enlace y la cookie
 * solo valen mientras la persona siga suscrita: si se da de baja, deja de verlo.
 * El enlace NO abre el vídeo por sí solo: pide un código de 6 cifras que se envía
 * al correo del suscriptor. Así, si alguien reenvía su enlace, quien lo recibe no
 * puede entrar (el código le llega al dueño del correo, no a él).
 */

const SECRET = process.env.ADMIN_SECRET ?? "dev-only-not-secure-change-me";
const SITE = "https://juanandresromero.es";
export const VIDEO_COOKIE = "nl_video";
export const VIDEO_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

function sign(data: string): string {
  return crypto.createHmac("sha256", SECRET).update(`video:${data}`).digest("hex").slice(0, 32);
}

export function videoAccessToken(email: string): string {
  const data = Buffer.from(email.trim().toLowerCase()).toString("base64url");
  return `${data}.${sign(data)}`;
}

export function videoAccessUrl(email: string): string {
  return `${SITE}/video/acceso?t=${encodeURIComponent(videoAccessToken(email))}`;
}

function emailFromToken(token: string | undefined | null): string | null {
  if (!token) return null;
  const [data, sig] = token.split(".");
  if (!data || !sig) return null;
  const expected = sign(data);
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    return Buffer.from(data, "base64url").toString("utf8");
  } catch {
    return null;
  }
}

export async function isActiveSubscriber(email: string): Promise<boolean> {
  const rows = await sql<{ status: string }[]>`
    SELECT status FROM subscribers WHERE email = ${email.trim().toLowerCase()}
  `;
  return rows[0]?.status === "active";
}

/* Correo del suscriptor con acceso válido (token válido y suscripción activa). */
export async function subscriberFromToken(token: string | undefined | null): Promise<string | null> {
  const email = emailFromToken(token);
  if (!email) return null;
  try {
    return (await isActiveSubscriber(email)) ? email : null;
  } catch {
    return null;
  }
}

export async function grantVideoAccess(email: string): Promise<void> {
  const c = await cookies();
  c.set(VIDEO_COOKIE, videoAccessToken(email), {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: VIDEO_COOKIE_MAX_AGE,
  });
}

export async function currentVideoViewer(): Promise<string | null> {
  const c = await cookies();
  return subscriberFromToken(c.get(VIDEO_COOKIE)?.value);
}

/* Código de 6 cifras para confirmar el correo. Sin base de datos: se calcula con
   el correo y un intervalo de 10 minutos; vale el intervalo actual y el anterior. */
const CODE_WINDOW_MS = 10 * 60 * 1000;

function codeFor(email: string, windowIndex: number): string {
  const h = crypto
    .createHmac("sha256", SECRET)
    .update(`video-code:${email.trim().toLowerCase()}:${windowIndex}`)
    .digest();
  return String(h.readUInt32BE(0) % 1_000_000).padStart(6, "0");
}

export function videoCode(email: string): string {
  return codeFor(email, Math.floor(Date.now() / CODE_WINDOW_MS));
}

export function checkVideoCode(email: string, code: string): boolean {
  const clean = code.replace(/\D/g, "");
  if (clean.length !== 6) return false;
  const now = Math.floor(Date.now() / CODE_WINDOW_MS);
  return [now, now - 1].some((w) =>
    crypto.timingSafeEqual(Buffer.from(codeFor(email, w)), Buffer.from(clean)),
  );
}

/* Correo del enlace personal (aunque no haya cookie todavía). */
export async function subscriberFromLink(token: string | undefined | null): Promise<string | null> {
  return subscriberFromToken(token);
}

/* «marta@empresa.com» → «m•••@empresa.com», para enseñar a quién se envía el código. */
export function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return email;
  return `${user.slice(0, 1)}•••@${domain}`;
}
