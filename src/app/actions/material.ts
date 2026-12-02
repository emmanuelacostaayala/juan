"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/session";
import {
  createEntrega,
  deleteEntrega,
  listEntregas,
  regenerateMaterialToken,
  setMaterialPin,
  setVideos,
  updateEntrega,
  type MaterialVideo,
} from "@/lib/material";

async function requireAdmin() {
  const s = await getSession();
  if (!s) throw new Error("No autorizado");
  return s;
}

const clean = (v: unknown) => {
  const s = typeof v === "string" ? v.trim() : "";
  return s ? s.slice(0, 500) : null;
};

function refresh() {
  revalidatePath("/admin/material");
  revalidatePath("/material/[token]", "page");
}

export async function crearEntregaAction(data: {
  titulo: string; fecha: string; serie?: string; idea?: string; nota?: string; horizontal?: boolean;
}) {
  await requireAdmin();
  const titulo = clean(data.titulo);
  if (!titulo) throw new Error("Pon un título");
  const id = await createEntrega({
    titulo,
    fecha: clean(data.fecha) ?? "",
    serie: clean(data.serie),
    idea: clean(data.idea),
    nota: clean(data.nota),
    horizontal: !!data.horizontal,
  });
  refresh();
  return id;
}

export async function guardarEntregaAction(id: number, data: {
  titulo: string; fecha: string; serie?: string; idea?: string; nota?: string; horizontal?: boolean;
}) {
  await requireAdmin();
  const titulo = clean(data.titulo);
  if (!titulo) throw new Error("Pon un título");
  await updateEntrega(id, {
    titulo,
    fecha: clean(data.fecha) ?? "",
    serie: clean(data.serie),
    idea: clean(data.idea),
    nota: clean(data.nota),
    horizontal: !!data.horizontal,
  });
  refresh();
}

export async function guardarVideosAction(id: number, videos: MaterialVideo[]) {
  await requireAdmin();
  const ok = videos
    .filter((v) => v && typeof v.titulo === "string")
    .slice(0, 200)
    .map((v) => ({
      titulo: v.titulo.trim().slice(0, 200) || "Sin título",
      url: typeof v.url === "string" && v.url.startsWith("https://") ? v.url : null,
      nota: clean(v.nota),
      duracion: clean(v.duracion),
    }));
  await setVideos(id, ok);
  refresh();
}

export async function borrarEntregaAction(id: number) {
  await requireAdmin();
  await deleteEntrega(id);
  refresh();
}

export async function nuevoEnlaceAction() {
  await requireAdmin();
  const t = await regenerateMaterialToken();
  refresh();
  return t;
}

export async function listarEntregasAction() {
  await requireAdmin();
  return listEntregas();
}

export async function guardarPinAction(pin: string): Promise<string | null> {
  await requireAdmin();
  const v = pin.trim().slice(0, 40) || null;
  await setMaterialPin(v);
  refresh();
  return v;
}
