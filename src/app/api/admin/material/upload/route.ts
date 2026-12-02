import { NextResponse, type NextRequest } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { getSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Subida directa desde el navegador a Vercel Blob (vídeos grandes de Material JAR).
// Solo con sesión de admin. Los archivos se guardan en material/… con sufijo aleatorio.
export async function POST(req: NextRequest) {
  const body = (await req.json()) as HandleUploadBody;
  try {
    const result = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        const session = await getSession();
        if (!session) throw new Error("No autorizado");
        if (!pathname.startsWith("material/")) throw new Error("Ruta no permitida");
        return {
          allowedContentTypes: ["video/mp4", "video/quicktime", "video/webm", "image/jpeg", "image/png", "image/webp"],
          maximumSizeInBytes: 500 * 1024 * 1024,
          addRandomSuffix: true,
        };
      },
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
}
