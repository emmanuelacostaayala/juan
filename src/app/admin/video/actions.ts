"use server";

import { getSession } from "@/lib/session";
import { saveVideoFile, type VideoPart } from "@/lib/video-file";

const BLOB_RE = /^https:\/\/[a-z0-9.-]+\.blob\.vercel-storage\.com\/video-exclusivo\//i;

export async function saveVideoFileAction(parts: VideoPart[], type: string, name: string): Promise<void> {
  if (!(await getSession())) throw new Error("No autorizado");
  if (!parts.length || parts.length > 999) throw new Error("Archivo no válido");
  for (const p of parts) {
    if (!BLOB_RE.test(p.url) || !Number.isFinite(p.size) || p.size <= 0) throw new Error("Archivo no válido");
  }
  const t = /^video\/[a-z0-9.+-]+$/i.test(type) ? type : "video/mp4";
  await saveVideoFile(parts.map((p) => ({ url: p.url, size: p.size })), t, name.slice(0, 200));
}
