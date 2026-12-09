import { NextResponse, type NextRequest } from "next/server";

/* Enlace personal del email: ya no abre el vídeo directamente. Lleva a /video con
   el enlace, donde se pide el código que se envía al correo del suscriptor. Así,
   si alguien reenvía su enlace, quien lo recibe no puede entrar. */
export async function GET(req: NextRequest) {
  const url = new URL("/video", req.url);
  const t = req.nextUrl.searchParams.get("t");
  if (t) url.searchParams.set("t", t);
  return NextResponse.redirect(url);
}
