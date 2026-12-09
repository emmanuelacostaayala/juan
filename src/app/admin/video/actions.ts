"use server";

import { getSession } from "@/lib/session";
import { deleteOtherChunks, saveVideoFile, type VideoPart } from "@/lib/video-file";

const PART_RE = /^db:([a-z0-9-]+)\/\d+$/i;

export async function saveVideoFileAction(parts: VideoPart[], type: string, name: string): Promise<void> {
  if (!(await getSession())) throw new Error("No autorizado");
  if (!parts.length || parts.length > 999) throw new Error("Archivo no válido");
  for (const p of parts) {
    if (!PART_RE.test(p.url) || !Number.isFinite(p.size) || p.size <= 0) throw new Error("Archivo no válido");
  }
  const t = /^video\/[a-z0-9.+-]+$/i.test(type) ? type : "video/mp4";
  const id = PART_RE.exec(parts[0].url)![1];
  if (parts.some((p) => PART_RE.exec(p.url)![1] !== id)) throw new Error("Archivo no válido");
  await saveVideoFile(parts.map((p) => ({ url: p.url, size: p.size })), t, name.slice(0, 200));
  await deleteOtherChunks(id);
}
