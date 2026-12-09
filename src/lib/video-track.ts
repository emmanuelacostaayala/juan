/* Avisa a la web (una vez por visita y tipo) de que se reprodujo o terminó el vídeo. */
const sent = new Set<string>();
export function trackVideo(kind: "play" | "complete"): void {
  if (sent.has(kind)) return;
  sent.add(kind);
  fetch("/video/evento", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind }),
    keepalive: true,
  }).catch(() => {});
}
