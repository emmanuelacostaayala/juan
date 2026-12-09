import { NextResponse, type NextRequest } from "next/server";
import { put } from "@vercel/blob";
import { getSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Un trozo del vídeo exclusivo (máx. 4 MB, por el límite de Vercel). Solo con sesión de admin.
// Se guarda con sufijo aleatorio: la dirección no se puede adivinar y nunca sale en la web.
const MAX = 4 * 1024 * 1024;

export async function POST(req: NextRequest) {
  if (!(await getSession())) return NextResponse.json({ error: "Tienes que entrar en el panel." }, { status: 401 });
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json({ error: "Almacenamiento no configurado." }, { status: 500 });
  }
  const id = (req.nextUrl.searchParams.get("id") ?? "").replace(/[^a-z0-9-]/gi, "").slice(0, 40);
  const n = Number(req.nextUrl.searchParams.get("n"));
  if (!id || !Number.isInteger(n) || n < 0 || n > 999) {
    return NextResponse.json({ error: "Petición no válida." }, { status: 400 });
  }
  const body = Buffer.from(await req.arrayBuffer());
  if (!body.length || body.length > MAX) return NextResponse.json({ error: "Trozo no válido." }, { status: 400 });
  try {
    const blob = await put(`video-exclusivo/${id}/${String(n).padStart(3, "0")}.bin`, body, {
      access: "public",
      contentType: "application/octet-stream",
      addRandomSuffix: true,
    });
    return NextResponse.json({ url: blob.url, size: body.length });
  } catch (err) {
    console.error("[video chunk] blob error", err);
    return NextResponse.json({ error: "Error al guardar el trozo." }, { status: 500 });
  }
}
