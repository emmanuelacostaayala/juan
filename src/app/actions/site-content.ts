"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/session";
import { saveSiteContent } from "@/lib/content";

const KEY_RE = /^[a-z0-9_.-]{1,80}$/i;
const MAX_VALUE = 20_000;

/** ¿La persona que mira la web tiene sesión de /admin? (activa el modo edición) */
export async function canEditSite(): Promise<boolean> {
  return (await getSession()) !== null;
}

export type SaveContentResult = { ok: true } | { ok: false; error: string };

/**
 * Guarda los cambios del modo edición. `null` = volver al texto original.
 */
export async function saveContent(
  changes: Record<string, string | null>,
): Promise<SaveContentResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Tu sesión ha caducado. Entra de nuevo en /admin." };

  const clean: Record<string, string | null> = {};
  for (const [key, value] of Object.entries(changes ?? {})) {
    if (!KEY_RE.test(key)) return { ok: false, error: `Clave no válida: ${key}` };
    if (value !== null && (typeof value !== "string" || value.length > MAX_VALUE)) {
      return { ok: false, error: `Texto demasiado largo en ${key}` };
    }
    clean[key] = value;
  }
  if (Object.keys(clean).length === 0) return { ok: true };

  try {
    await saveSiteContent(clean, session.email);
  } catch (err) {
    console.error("[content] error al guardar", err);
    return { ok: false, error: "No se pudo guardar. Inténtalo otra vez." };
  }
  revalidatePath("/", "layout");
  return { ok: true };
}
