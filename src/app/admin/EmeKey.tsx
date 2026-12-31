"use client";

import { useState } from "react";

/* Crea la clave con la que EME lee el seguimiento de las news y la copia. */
export default function EmeKey() {
  const [msg, setMsg] = useState("");
  const [confirming, setConfirming] = useState(false);

  const create = async () => {
    setConfirming(false);
    setMsg("Creando…");
    try {
      const res = await fetch("/api/admin/eme-key", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      await navigator.clipboard.writeText(data.key);
      setMsg("Clave copiada. Pégala en EME: no se vuelve a enseñar.");
    } catch (err) {
      setMsg((err as Error).message || "No se pudo crear la clave.");
    }
  };

  const btn = { textDecoration: "underline", cursor: "pointer", background: "none", border: 0, padding: 0, font: "inherit" } as const;
  return (
    <p style={{ fontSize: 14, color: "#666", margin: "0 0 1rem" }}>
      Seguimiento en EME:{" "}
      {confirming ? (
        <>
          si ya había una clave, dejará de valer.{" "}
          <button type="button" style={btn} onClick={create}>Crear y copiar</button>{" · "}
          <button type="button" style={btn} onClick={() => setConfirming(false)}>Cancelar</button>
        </>
      ) : (
        <button type="button" style={btn} onClick={() => { setMsg(""); setConfirming(true); }}>Crear clave para EME</button>
      )}
      {msg && <span role="status"> {msg}</span>}
    </p>
  );
}
