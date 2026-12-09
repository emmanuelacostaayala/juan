import { type NextRequest } from "next/server";
import { getSession } from "@/lib/session";
import { currentVideoViewer } from "@/lib/video-access";
import { getVideoFile, readVideoChunk } from "@/lib/video-file";

/*
 * Sirve el vídeo exclusivo subido en /admin/video. El archivo está guardado en
 * trozos; esta ruta los junta por detrás (salen de la base de datos, nunca de una
 * dirección pública) y lo entrega en tramos (206) de 3 MB como máximo, solo a quien tiene
 * acceso (cookie del código por correo) o a una sesión del panel. Si alguien
 * copia esta dirección y la pasa, a la otra persona no le carga.
 */

export const dynamic = "force-dynamic";

const CHUNK = 3 * 1024 * 1024;

export async function GET(req: NextRequest) {
  const allowed = (await currentVideoViewer()) || (await getSession());
  if (!allowed) return new Response("Acceso solo para suscriptores", { status: 403 });

  const file = await getVideoFile();
  if (!file) return new Response("No encontrado", { status: 404 });
  const size = file.size;

  // Rango pedido por el navegador: «bytes=A-», «bytes=A-B» o «bytes=-N».
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get("range") ?? "");
  let start = 0;
  let end = size - 1;
  if (m && m[1]) {
    start = parseInt(m[1], 10);
    if (m[2]) end = parseInt(m[2], 10);
  } else if (m && m[2]) {
    start = Math.max(0, size - parseInt(m[2], 10));
  }
  if (start >= size) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  }
  end = Math.min(end, start + CHUNK - 1, size - 1);

  // Trozo guardado en el que cae «start»; se responde como mucho hasta su final.
  let offset = 0;
  let part = file.parts[0];
  for (const p of file.parts) {
    if (start < offset + p.size) {
      part = p;
      break;
    }
    offset += p.size;
  }
  end = Math.min(end, offset + part.size - 1);

  const data = await readVideoChunk(part.url, start - offset, end - start + 1);
  if (!data || data.length !== end - start + 1) return new Response("No disponible", { status: 502 });

  return new Response(new Uint8Array(data), {
    status: 206,
    headers: {
      "Content-Type": file.type,
      "Content-Length": String(end - start + 1),
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, no-store",
      "Content-Disposition": "inline",
      "X-Robots-Tag": "noindex",
    },
  });
}
