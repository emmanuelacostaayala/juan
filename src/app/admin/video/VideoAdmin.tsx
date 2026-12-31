"use client";

import { useState } from "react";

/* Panel para subir el vídeo exclusivo de la newsletter a la web (sin YouTube). */
export default function VideoAdmin({ current, activeTitle }: { current: { name: string; updatedAt: string } | null; activeTitle: string }) {
  const [file, setFile] = useState(current);
  const [progress, setProgress] = useState<number | null>(null);
  const [msg, setMsg] = useState<string>("");
  const [preview, setPreview] = useState(0);

  const onPick = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    setMsg("");
    setProgress(0);
    try {
      const CHUNK = 3 * 1024 * 1024; // margen bajo el límite de 4,5 MB de Vercel
      const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const total = Math.ceil(f.size / CHUNK);
      const parts: { url: string; size: number }[] = [];
      for (let i = 0; i < total; i++) {
        const piece = f.slice(i * CHUNK, Math.min(f.size, (i + 1) * CHUNK));
        let res: Response | null = null;
        for (let tryN = 0; tryN < 3; tryN++) {
          res = await fetch(`/api/admin/video/chunk?id=${id}&n=${i}`, {
            method: "POST",
            headers: { "Content-Type": "application/octet-stream" },
            body: piece,
          }).catch(() => null);
          if (res?.ok) break;
        }
        if (!res?.ok) {
          const j = res ? await res.json().catch(() => null) : null;
          throw new Error(j?.error || "Se cortó la conexión. Vuelve a intentarlo.");
        }
        parts.push(await res.json());
        setProgress(Math.round(((i + 1) / total) * 100));
      }
      const saved = await fetch("/api/admin/video/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parts, type: f.type || "video/mp4", name: f.name }),
      }).catch(() => null);
      if (!saved?.ok) {
        const j = saved ? await saved.json().catch(() => null) : null;
        throw new Error(j?.error || "Se cortó la conexión. Vuelve a intentarlo.");
      }
      setFile({ name: f.name, updatedAt: new Date().toISOString() });
      setPreview((n) => n + 1);
      setMsg("Vídeo subido y guardado. Ya es el que se ve en /video.");
    } catch (err) {
      setMsg(`No se pudo subir: ${(err as Error).message}`);
    } finally {
      setProgress(null);
    }
  };

  return (
    <main style={{ maxWidth: 820, margin: "0 auto", padding: "6rem 1.5rem 4rem", color: "#111", fontFamily: "var(--font-sans)" }}>
      <p><a href="/admin" style={{ color: "#666" }}>← Volver al panel</a></p>
      <h1 style={{ fontSize: "2rem", fontWeight: 700, margin: "1rem 0 0.5rem" }}>Vídeo exclusivo de la newsletter</h1>
      <p style={{ color: "#555", lineHeight: 1.5 }}>
        Sube aquí el archivo del vídeo (mp4). Se guarda en la web, no en YouTube, y solo lo pueden ver los
        suscriptores con el código que les llega al correo. Si subes otro, sustituye al anterior.
      </p>
      <p style={{ color: "#555" }}>Vídeo activo ahora en /video: <b>{activeTitle}</b>. El archivo que subas aquí es el que verán los suscriptores.</p>

      <div style={{ border: "1px solid #ddd", borderRadius: 12, padding: "1.5rem", margin: "1.5rem 0" }}>
        {file ? (
          <p style={{ margin: "0 0 1rem" }}>
            ✓ Archivo subido: <b>{file.name}</b> ({new Date(file.updatedAt).toLocaleString("es-ES")})
          </p>
        ) : (
          <p style={{ margin: "0 0 1rem", color: "#a00" }}>Todavía no hay ningún vídeo subido.</p>
        )}
        <label style={{ display: "inline-block", background: "#000", color: "#fff", padding: "0.8rem 1.4rem", borderRadius: 8, cursor: "pointer", fontWeight: 700 }}>
          {file ? "Cambiar vídeo" : "Subir vídeo"}
          <input type="file" accept="video/mp4,video/quicktime,video/webm" hidden disabled={progress !== null} onChange={(e) => onPick(e.target.files)} />
        </label>
        {progress !== null && <p style={{ marginTop: "1rem" }}>Subiendo… {progress}% (no cierres esta pestaña)</p>}
        {msg && <p style={{ marginTop: "1rem" }}>{msg}</p>}
      </div>

      {file && (
        <div>
          <p style={{ color: "#555" }}>Vista previa (solo la ves tú, porque has entrado en el panel):</p>
          <video key={preview} src="/video/archivo?admin=1" controls playsInline style={{ width: "100%", borderRadius: 12, background: "#000" }} />
        </div>
      )}
    </main>
  );
}
