import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/session";
import { deleteOtherChunks, saveVideoFile, type VideoPart } from "@/lib/video-file";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/*
 * Último paso de la subida del vídeo exclusivo: guarda la lista de trozos.
 * Es una dirección fija y no una Server Action: las acciones cambian de código
 * en cada publicación, y con la pestaña abierta de antes fallaba al terminar.
 */

const PART_RE = /^db:([a-z0-9-]+)\/\d+$/i;

export async function POST(req: NextRequest) {
  if (!(await getSession())) return NextResponse.json({ error: "Tienes que entrar en el panel." }, { status: 401 });
  const bad = () => NextResponse.json({ error: "Archivo no válido." }, { status: 400 });
  // Solo JSON: así otra web no puede enviarlo con la sesión abierta.
  if (!req.headers.get("content-type")?.startsWith("application/json")) return bad();
  const data = (await req.json().catch(() => null)) as { parts?: VideoPart[]; type?: string; name?: string } | null;
  const parts = data?.parts;
  if (!Array.isArray(parts) || !parts.length || parts.length > 999) return bad();
  for (const p of parts) {
    if (!PART_RE.test(String(p?.url)) || !Number.isFinite(p.size) || p.size <= 0) return bad();
  }
  const id = PART_RE.exec(parts[0].url)![1];
  if (parts.some((p) => PART_RE.exec(p.url)![1] !== id)) return bad();
  const type = String(data?.type ?? "");
  try {
    await saveVideoFile(
      parts.map((p) => ({ url: p.url, size: p.size })),
      /^video\/[a-z0-9.+-]+$/i.test(type) ? type : "video/mp4",
      String(data?.name ?? "vídeo").slice(0, 200),
    );
    await deleteOtherChunks(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[video save] db error", err);
    return NextResponse.json({ error: "No se pudo guardar el vídeo. Vuelve a intentarlo." }, { status: 500 });
  }
}
