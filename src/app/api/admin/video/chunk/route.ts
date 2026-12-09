import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/session";
import { saveVideoChunk } from "@/lib/video-file";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Un trozo del vídeo exclusivo (máx. 4 MB, por el límite de Vercel). Solo con sesión de admin.
// Se guarda en la base de datos de la web (no en Vercel Blob, que fallaba al subir).
const MAX = 4 * 1024 * 1024;

export async function POST(req: NextRequest) {
  if (!(await getSession())) return NextResponse.json({ error: "Tienes que entrar en el panel." }, { status: 401 });
  const id = (req.nextUrl.searchParams.get("id") ?? "").replace(/[^a-z0-9-]/gi, "").slice(0, 40);
  const n = Number(req.nextUrl.searchParams.get("n"));
  if (!id || !Number.isInteger(n) || n < 0 || n > 999) {
    return NextResponse.json({ error: "Petición no válida." }, { status: 400 });
  }
  const body = Buffer.from(await req.arrayBuffer());
  if (!body.length || body.length > MAX) return NextResponse.json({ error: "Trozo no válido." }, { status: 400 });
  try {
    await saveVideoChunk(id, n, body);
    return NextResponse.json({ url: `db:${id}/${n}`, size: body.length });
  } catch (err) {
    console.error("[video chunk] db error", err);
    return NextResponse.json({ error: `Error al guardar el trozo (${(err as Error).message})` }, { status: 500 });
  }
}
