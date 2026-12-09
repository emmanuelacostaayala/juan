import { open, stat } from "node:fs/promises";
import path from "node:path";
import { type NextRequest } from "next/server";
import { currentVideoViewer } from "@/lib/video-access";
import { currentExclusiveVideo } from "@/lib/video";

/*
 * Sirve el archivo del vídeo exclusivo (carpeta private-video, que NO es pública).
 * Solo responde a quien tiene la cookie de acceso (se consigue con el código del
 * correo). Si alguien copia esta dirección y la pasa, a la otra persona no le carga.
 * Se sirve en trozos (206) de 3 MB como máximo, para no pasar el límite de Vercel.
 */

export const dynamic = "force-dynamic";

const CHUNK = 3 * 1024 * 1024;

export async function GET(req: NextRequest) {
  const v = currentExclusiveVideo();
  if (!v.file) return new Response("No encontrado", { status: 404 });
  if (!(await currentVideoViewer())) return new Response("Acceso solo para suscriptores", { status: 403 });

  const file = path.join(process.cwd(), "private-video", path.basename(v.file));
  const size = (await stat(file)).size;

  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get("range") ?? "");
  let start = m && m[1] ? parseInt(m[1], 10) : 0;
  let end = m && m[2] ? parseInt(m[2], 10) : size - 1;
  if (m && !m[1] && m[2]) {
    start = Math.max(0, size - parseInt(m[2], 10));
    end = size - 1;
  }
  if (start >= size) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  }
  end = Math.min(end, start + CHUNK - 1, size - 1);

  const len = end - start + 1;
  const buf = Buffer.alloc(len);
  const fh = await open(file, "r");
  try {
    await fh.read(buf, 0, len, start);
  } finally {
    await fh.close();
  }

  return new Response(buf, {
    status: 206,
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(len),
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Accept-Ranges": "bytes",
      "Cache-Control": "private, no-store",
      "Content-Disposition": "inline",
      "X-Robots-Tag": "noindex",
    },
  });
}
