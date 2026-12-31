import { NextResponse, type NextRequest } from "next/server";
import { logClick } from "@/lib/newsletter-stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* Enlace de la newsletter: cuenta el clic y lleva a su destino. */
export async function GET(req: NextRequest) {
  const url = await logClick(req.nextUrl.searchParams);
  const res = NextResponse.redirect(url ?? new URL("/", req.url), 302);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
