import { type NextRequest } from "next/server";
import { currentVideoViewer } from "@/lib/video-access";
import { currentExclusiveVideo } from "@/lib/video";
import { logVideoEvent } from "@/lib/video-stats";

/* El reproductor avisa aquí cuando alguien le da a reproducir o lo termina. */
export async function POST(req: NextRequest) {
  const viewer = await currentVideoViewer();
  if (!viewer) return new Response(null, { status: 204 });
  let kind = "";
  try {
    kind = String((await req.json())?.kind ?? "");
  } catch {}
  if (kind !== "play" && kind !== "complete") return new Response(null, { status: 204 });
  await logVideoEvent(viewer, currentExclusiveVideo().id, kind);
  return new Response(null, { status: 204 });
}
