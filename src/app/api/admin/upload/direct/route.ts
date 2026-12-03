import { NextResponse, type NextRequest } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { getSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Subida directa desde el navegador a Vercel Blob para las imágenes de la
// newsletter (portada y cuerpo). Así el archivo no pasa por la función y no
// choca con el límite de 4,5 MB por petición de Vercel. Mismo sistema que
// Material JAR. Solo con sesión de admin.
export async function POST(req: NextRequest) {
  const body = (await req.json()) as HandleUploadBody;
  try {
    const result = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        const session = await getSession();
        if (!session) throw new Error("No autorizado. Vuelve a entrar en el panel.");
        if (!pathname.startsWith("newsletter/")) throw new Error("Ruta no permitida");
        return {
          allowedContentTypes: ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"],
          maximumSizeInBytes: 25 * 1024 * 1024,
          addRandomSuffix: true,
        };
      },
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
}
