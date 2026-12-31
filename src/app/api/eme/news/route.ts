import { NextResponse, type NextRequest } from "next/server";
import { validEmeKey } from "@/lib/eme-key";
import { newsReport } from "@/lib/newsletter-report";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* Seguimiento de las news para EME. Lleva correos de suscriptores (fallos y
   devoluciones): solo con la clave, en la cabecera Authorization. */
export async function GET(req: NextRequest) {
  const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };
  try {
    if (!(await validEmeKey(req.headers.get("authorization")))) {
      return NextResponse.json({ error: "Clave no válida." }, { status: 401, headers });
    }
    return NextResponse.json(await newsReport(), { headers });
  } catch (err) {
    console.error("[eme news]", err);
    return NextResponse.json({ error: "No se pudo leer el seguimiento." }, { status: 500, headers });
  }
}
