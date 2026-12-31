import { type NextRequest } from "next/server";
import { logOpen } from "@/lib/newsletter-stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

/* Imagen invisible de la newsletter: cuenta una apertura, sin saber de quién. */
export async function GET(req: NextRequest) {
  await logOpen(req.nextUrl.searchParams);
  return new Response(new Uint8Array(GIF), {
    headers: { "Content-Type": "image/gif", "Cache-Control": "no-store" },
  });
}
