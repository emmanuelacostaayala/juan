import { type NextRequest } from "next/server";
import { getSession } from "@/lib/session";
import { currentVideoViewer } from "@/lib/video-access";
import { getVideoFile } from "@/lib/video-file";

/*
 * Sirve el vídeo exclusivo subido en /admin/video. La dirección real del archivo
 * no sale nunca en la web: esta ruta lo pide por detrás y lo entrega en trozos
 * (206) de 3 MB como máximo, y solo a quien tiene acceso (cookie del código por
 * correo) o a una sesión del panel. Si alguien copia esta dirección y la pasa,
 * a la otra persona no le carga.
 */

export const dynamic = "force-dynamic";

const CHUNK = 3 * 1024 * 1024;

export async function GET(req: NextRequest) {
  const allowed = (await currentVideoViewer()) || (await getSession());
  if (!allowed) return new Response("Acceso solo para suscriptores", { status: 403 });

  const file = await getVideoFile();
  if (!file) return new Response("No encontrado", { status: 404 });

  // Tamaño del archivo (cabecera del propio Blob).
  const head = await fetch(file.url, { method: "HEAD", cache: "no-store" });
  if (!head.ok) return new Response("No encontrado", { status: 404 });
  const size = Number(head.headers.get("content-length") ?? 0);
  if (!size) return new Response("No encontrado", { status: 404 });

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

  const res = await fetch(file.url, { headers: { Range: `bytes=${start}-${end}` }, cache: "no-store" });
  if (!res.ok || !res.body) return new Response("No disponible", { status: 502 });

  return new Response(res.body, {
    status: 206,
    headers: {
      "Content-Type": head.headers.get("content-type") || "video/mp4",
      "Content-Length": String(end - start + 1),
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, no-store",
      "Content-Disposition": "inline",
      "X-Robots-Tag": "noindex",
    },
  });
}
