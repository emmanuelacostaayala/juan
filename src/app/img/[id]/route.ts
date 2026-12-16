import { type NextRequest } from "next/server";
import { readImage } from "@/lib/image-store";

export const runtime = "nodejs";

// Sirve las imágenes subidas desde el panel que se guardaron en la base de datos.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-z0-9-]+\.[a-z0-9]+$/i.test(id)) return new Response("Not found", { status: 404 });
  const img = await readImage(id).catch(() => null);
  if (!img) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(img.data), {
    headers: {
      "Content-Type": img.contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
