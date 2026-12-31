"use server";

import { sql } from "@/lib/db";
import { mailer, FROM } from "@/lib/mail";
import { renderNewsletterEmail } from "@/lib/newsletter-template";
import { subscribeNewsletter } from "@/app/actions/newsletter";
import { checkVideoCode, grantVideoAccess, isActiveSubscriber, maskEmail, subscriberFromLink, videoCode } from "@/lib/video-access";
import { currentExclusiveVideo } from "@/lib/video";
import { logVideoEvent } from "@/lib/video-stats";

export type VideoGateState = {
  ok: boolean;
  error?: string;
  /* Se ha enviado el código: ahora hay que escribirlo. */
  codeSent?: boolean;
  /* Correo al que se envió (oculto en parte) y el correo completo para el paso 2. */
  masked?: string;
  email?: string;
  unlocked?: boolean;
  /* El correo se escribió a mano: no se dice si está suscrito o no. */
  unsure?: boolean;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function unsubscribeUrl(email: string): Promise<string> {
  const rows = await sql<{ unsubscribe_token: string | null }[]>`
    SELECT unsubscribe_token FROM subscribers WHERE email = ${email}
  `;
  return `https://juanandresromero.es/unsubscribe?t=${encodeURIComponent(rows[0]?.unsubscribe_token ?? "")}`;
}

async function sendCode(email: string): Promise<VideoGateState> {
  try {
    const code = videoCode(email);
    const { html, text } = renderNewsletterEmail({
      title: "Tu código para ver el vídeo",
      body: `Tu código para ver **${currentExclusiveVideo().title}** es:\n\n## ${code}\n\nEscríbelo en la página del vídeo. Caduca en unos 10 minutos. Si no lo has pedido tú, ignora este correo.`,
      unsubscribeUrl: await unsubscribeUrl(email),
    });
    await mailer.sendMail({ from: FROM, to: email, subject: `Tu código: ${code}`, html, text });
  } catch (err) {
    console.error("[video] código no enviado", err);
    return { ok: false, error: "No se pudo enviar el código. Inténtalo de nuevo en unos minutos." };
  }
  return { ok: true, codeSent: true, email, masked: maskEmail(email) };
}

/*
 * Formulario de /video. Siempre se confirma el correo con un código de 6 cifras
 * antes de enseñar el vídeo, así que un enlace reenviado o un correo inventado
 * no sirven:
 * - step=link: viene del enlace personal del email → código a ese correo.
 * - step=login: ya suscrito, escribe solo su correo → código si está suscrito.
 *   La respuesta es la misma si no lo está, para no revelar quién recibe la newsletter.
 * - step=email: escribe su correo; si no está suscrito, se suscribe → código.
 * - step=code: escribe el código → se abre el vídeo en ese navegador.
 */
export async function unlockVideo(
  prev: VideoGateState | null,
  formData: FormData,
): Promise<VideoGateState> {
  const step = String(formData.get("step") ?? "email");
  if (String(formData.get("company") ?? "").trim()) return { ok: true, codeSent: true };

  if (step === "code") {
    const email = String(formData.get("email") ?? prev?.email ?? "").trim().toLowerCase();
    const code = String(formData.get("code") ?? "");
    const back = { ...(prev ?? { ok: false }), codeSent: true, email, masked: maskEmail(email) };
    if (!email || !checkVideoCode(email, code)) {
      return { ...back, ok: false, error: "El código no es correcto o ha caducado." };
    }
    try {
      if (!(await isActiveSubscriber(email))) return { ...back, ok: false, error: "Este correo no está suscrito." };
    } catch {
      return { ...back, ok: false, error: "No se pudo comprobar. Inténtalo de nuevo en unos minutos." };
    }
    await grantVideoAccess(email);
    await logVideoEvent(email, currentExclusiveVideo().id, "unlock");
    return { ok: true, unlocked: true };
  }

  if (step === "link") {
    const email = await subscriberFromLink(String(formData.get("t") ?? ""));
    if (!email) return { ok: false, error: "Este enlace ya no es válido. Escribe tu correo." };
    return sendCode(email);
  }

  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!email || !EMAIL_RE.test(email)) return { ok: false, error: "Correo no válido." };

  let active = false;
  try {
    active = await isActiveSubscriber(email);
  } catch (err) {
    console.error("[video] error al comprobar suscriptor", err);
    return { ok: false, error: "No se pudo comprobar. Inténtalo de nuevo en unos minutos." };
  }
  if (step === "login") {
    if (active) {
      const sent = await sendCode(email);
      return sent.ok ? { ...sent, unsure: true } : sent;
    }
    return { ok: true, codeSent: true, unsure: true, email, masked: maskEmail(email) };
  }
  if (!active) {
    const res = await subscribeNewsletter(null, formData);
    if (!res.ok) return { ok: false, error: res.error };
  }
  return sendCode(email);
}
