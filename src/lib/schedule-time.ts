/*
 * Horas de la newsletter programada. Marta trabaja en República Dominicana
 * (UTC-4) y la newsletter suele salir en hora de España: el panel deja elegir
 * la zona y enseña siempre las dos.
 */

export const ZONES = [
  { id: "Europe/Madrid", label: "Hora de España (Madrid)", short: "España" },
  { id: "America/Santo_Domingo", label: "Hora de República Dominicana (UTC-4)", short: "RD" },
] as const;

export type ZoneId = (typeof ZONES)[number]["id"];

export function isZone(z: string): z is ZoneId {
  return ZONES.some((x) => x.id === z);
}

/* Diferencia (ms) entre la hora de la zona y UTC en ese instante. */
function offsetAt(ts: number, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(ts));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(ts / 1000) * 1000;
}

/* «2026-12-10» + «10:00» en Europe/Madrid → instante UTC. null si no es válido. */
export function zonedToUtc(date: string, time: string, tz: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!d || !t) return null;
  const wall = Date.UTC(+d[1], +d[2] - 1, +d[3], +t[1], +t[2]);
  if (Number.isNaN(wall)) return null;
  let ts = wall - offsetAt(wall, tz);
  ts = wall - offsetAt(ts, tz); // segunda pasada por si cae en cambio de hora
  return new Date(ts);
}

/* Fecha y hora del instante en una zona, para los inputs (YYYY-MM-DD, HH:MM). */
export function utcToZonedParts(when: Date, tz: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(when);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
}

/* «miércoles 10 dic, 10:00» en la zona dada. */
export function formatIn(when: Date, tz: string): string {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: tz,
    weekday: "long",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(when);
}

/* «miércoles 10 dic, 10:00 en España · 05:00 en RD». */
export function formatBoth(when: Date): string {
  const es = formatIn(when, "Europe/Madrid");
  const rd = new Intl.DateTimeFormat("es-ES", {
    timeZone: "America/Santo_Domingo",
    hour: "2-digit",
    minute: "2-digit",
    ...(utcToZonedParts(when, "Europe/Madrid").date !== utcToZonedParts(when, "America/Santo_Domingo").date
      ? { weekday: "short", day: "numeric" }
      : {}),
  }).format(when);
  return `${es} en España · ${rd} en RD`;
}
