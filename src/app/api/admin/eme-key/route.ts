import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/session";
import { createEmeKey } from "@/lib/eme-key";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!(await getSession())) return NextResponse.json({ error: "Tienes que entrar en el panel." }, { status: 401 });
  // Solo JSON: así otra web no puede pedirla con la sesión abierta.
  if (!req.headers.get("content-type")?.startsWith("application/json")) return NextResponse.json({ error: "Petición no válida." }, { status: 400 });
  try {
    return NextResponse.json({ key: await createEmeKey() }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[eme key]", err);
    return NextResponse.json({ error: "No se pudo crear la clave." }, { status: 500 });
  }
}
