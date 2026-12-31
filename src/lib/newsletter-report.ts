import "server-only";

import { sql } from "@/lib/db";
import { ensureBounces, lastBounceCheck } from "@/lib/newsletter-bounces";
import { ensureDeliveries, ensureScheduleColumns } from "@/lib/newsletter-send";
import { ensureNewsletterStats, getNewsletterStats } from "@/lib/newsletter-stats";

/*
 * Seguimiento de las news para EME (31-dic-2026, lo pidió Marta): primero «La news ha
 * sido enviada» (al acabar la última tanda, comprobado persona a persona) y a las 24
 * horas el análisis. Los textos salen de plantillas: no se usa ninguna IA.
 */

type Fail = { correo: string; motivo: string };
export type NewsReport = {
  id: number;
  titulo: string;
  estado: "programada" | "enviando" | "enviada";
  programada: string | null;
  inicio: string | null;
  fin: string | null;
  enviados: number;
  a_todos: boolean | null;
  fallidos: Fail[];
  devueltos: (Fail & { fecha: string })[];
  aviso: string;
  medida: boolean;
  abiertas: number | null;
  clics: number | null;
  tasa_apertura: number | null;
  tasa_clic: number | null;
  enlaces: { enlace: string; personas: number }[];
  evolucion: { horas: number; abiertas: number; clics: number }[];
  analisis_desde: string | null;
  analisis: string | null;
};

const HOUR = 3_600_000;
const STEPS = [1, 6, 24, 72, 168];
const pct = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 100) : 0);
const people = (n: number) => (n === 1 ? "1 persona" : `${n} personas`);
const madrid = (d: Date) => d.toLocaleString("es-ES", { timeZone: "Europe/Madrid", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

type Row = {
  id: number; title: string; scheduled_at: Date | null; sending_started_at: Date | null; sent_at: Date | null;
  recipients_count: number | null; missing_count: number | null; tracked: boolean; start: Date | null; ok: number;
};

export async function newsReport(limit = 20): Promise<{ generado: string; devoluciones_revisadas: string | null; news: NewsReport[] }> {
  await ensureScheduleColumns();
  await ensureDeliveries();
  await ensureNewsletterStats();
  await ensureBounces();
  const rows = await sql<Row[]>`
    SELECT p.id, p.title, p.scheduled_at, p.sending_started_at, p.sent_at, p.recipients_count, p.missing_count, p.tracked,
           (SELECT MIN(sent_at) FROM newsletter_deliveries d WHERE d.post_id = p.id) AS start,
           (SELECT COUNT(*)::int FROM newsletter_deliveries d WHERE d.post_id = p.id AND ok) AS ok
    FROM newsletter_posts p
    WHERE p.sent_at IS NOT NULL OR p.scheduled_at IS NOT NULL
    ORDER BY COALESCE(p.sent_at, p.scheduled_at) DESC
    LIMIT ${limit}
  `;
  const ids = rows.map((r) => r.id).concat(0);
  const failed = await sql<{ post_id: number; email: string; error: string | null }[]>`
    SELECT post_id, email, error FROM newsletter_deliveries WHERE NOT ok AND post_id = ANY(${ids}::int[]) ORDER BY email
  `;
  const bounced = await sql<{ post_id: number; email: string; reason: string; bounced_at: Date }[]>`
    SELECT post_id, email, reason, bounced_at FROM newsletter_bounces WHERE post_id = ANY(${ids}::int[]) ORDER BY email
  `;
  // Primera señal de cada lector: así se sabe cuántos la habían abierto a cada hora.
  const events = await sql<{ post_id: number; opened: Date; clicked: Date | null }[]>`
    SELECT post_id, MIN(created_at) AS opened, MIN(created_at) FILTER (WHERE kind = 'click') AS clicked
    FROM newsletter_events WHERE post_id = ANY(${ids}::int[]) GROUP BY post_id, reader
  `;
  const stats = await getNewsletterStats();
  const checked = await lastBounceCheck();
  const now = Date.now();

  const news = rows.map((p): NewsReport => {
    const sent = Boolean(p.sent_at);
    const start = p.start ?? (sent ? p.sent_at : null);
    const enviados = p.ok || p.recipients_count || 0;
    const fallidos = failed.filter((f) => f.post_id === p.id).map((f) => ({ correo: f.email, motivo: f.error ?? "Zoho no aceptó el envío" }));
    const devueltos = bounced.filter((b) => b.post_id === p.id).map((b) => ({ correo: b.email, motivo: b.reason, fecha: b.bounced_at.toISOString() }));
    const faltan = Math.max(fallidos.length, p.missing_count ?? 0);
    // Envíos antiguos sin registro por persona: no se puede afirmar nada.
    const known = p.ok > 0;
    const aTodos = sent && known ? faltan === 0 && devueltos.length === 0 : null;

    const mine = events.filter((e) => e.post_id === p.id);
    const upTo = (h: number) => {
      const t = start!.getTime() + h * HOUR;
      return { horas: h, abiertas: mine.filter((e) => e.opened.getTime() <= t).length, clics: mine.filter((e) => e.clicked && e.clicked.getTime() <= t).length };
    };
    const evolucion = p.tracked && start ? STEPS.filter((h) => now >= start.getTime() + h * HOUR).map(upTo) : [];

    let aviso: string;
    if (!sent && !start) aviso = `Programada para el ${madrid(p.scheduled_at!)} (España).`;
    else if (!sent) aviso = `Se está enviando por tandas: ya ha salido a ${people(enviados)}.`;
    else if (!known) aviso = `La news fue enviada a ${people(enviados)}. Es anterior al registro por persona.`;
    else if (aTodos) aviso = `La news ha sido enviada a todos: ${people(enviados)}, sin fallos.`;
    else {
      const parts: string[] = [];
      if (faltan) parts.push(`no ha salido a ${people(faltan)}`);
      if (devueltos.length) parts.push(devueltos.length === 1 ? "1 ha venido devuelta" : `${devueltos.length} han venido devueltas`);
      aviso = `La news ha sido enviada a ${people(enviados)}, pero ${parts.join(" y ")}.`;
    }
    const st = stats[p.id];
    const medida = p.tracked && Boolean(start);
    return {
      id: p.id, titulo: p.title, estado: sent ? "enviada" : start ? "enviando" : "programada",
      programada: p.scheduled_at?.toISOString() ?? null, inicio: start?.toISOString() ?? null, fin: p.sent_at?.toISOString() ?? null,
      enviados, a_todos: aTodos, fallidos, devueltos, aviso, medida,
      abiertas: medida ? st?.opens ?? 0 : null, clics: medida ? st?.clicks ?? 0 : null,
      tasa_apertura: medida ? pct(st?.opens ?? 0, enviados) : null, tasa_clic: medida ? pct(st?.clicks ?? 0, enviados) : null,
      enlaces: (st?.links ?? []).map((l) => ({ enlace: l.link, personas: l.n })),
      evolucion,
      analisis_desde: medida && sent ? new Date(start!.getTime() + 24 * HOUR).toISOString() : null,
      analisis: null,
    };
  });

  for (const n of news) {
    if (n.estado !== "enviada") continue;
    if (!n.medida) {
      n.analisis = "Esta news salió sin medición: no se puede saber cuántas personas la abrieron.";
      continue;
    }
    const day = n.evolucion.find((e) => e.horas === 24);
    if (!day) continue;
    const rate = pct(day.abiertas, n.enviados);
    const t = [`A las 24 horas la han abierto unas ${people(day.abiertas)} de ${n.enviados} (${rate} %) y han pulsado un enlace ${people(day.clics)} (${pct(day.clics, n.enviados)} %).`];
    const before = news.filter((o) => o.inicio && n.inicio && o.inicio < n.inicio).flatMap((o) => {
      const d = o.evolucion.find((e) => e.horas === 24);
      return d && o.estado === "enviada" ? [pct(d.abiertas, o.enviados)] : [];
    });
    if (before.length) {
      const avg = Math.round(before.reduce((a, b) => a + b, 0) / before.length);
      const diff = rate - avg;
      t.push(Math.abs(diff) <= 3 ? `Va como la media de las anteriores (${avg} %).` : `Va ${diff > 0 ? "mejor" : "peor"} que la media de las anteriores (${avg} %).`);
    } else t.push("Es la primera con medición: todavía no hay otra con la que compararla.");
    if (n.enlaces[0]) t.push(`Lo más pulsado: ${n.enlaces[0].enlace}.`);
    if ((n.abiertas ?? 0) > day.abiertas) t.push(`Desde entonces ha subido a ${n.abiertas} (${n.tasa_apertura} %).`);
    n.analisis = t.join(" ");
  }
  return { generado: new Date(now).toISOString(), devoluciones_revisadas: checked?.toISOString() ?? null, news };
}
