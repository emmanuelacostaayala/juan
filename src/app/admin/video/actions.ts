"use server";

import { getSession } from "@/lib/session";
import { saveVideoFile } from "@/lib/video-file";

export async function saveVideoFileAction(url: string, name: string): Promise<void> {
  if (!(await getSession())) throw new Error("No autorizado");
  if (!/^https:\/\/[a-z0-9.-]+\.blob\.vercel-storage\.com\/video-exclusivo\//i.test(url)) {
    throw new Error("Archivo no válido");
  }
  await saveVideoFile(url, name.slice(0, 200));
}
