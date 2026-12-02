"use client";

import { useState, useTransition } from "react";
import { upload } from "@vercel/blob/client";
import { guardarPinAction,
  borrarEntregaAction,
  crearEntregaAction,
  guardarEntregaAction,
  guardarVideosAction,
  nuevoEnlaceAction,
} from "@/app/actions/material";
import type { MaterialVideo } from "@/lib/material";
import s from "./admin.module.css";

type Entrega = {
  id: number; titulo: string; fecha: string; serie: string | null; idea: string | null;
  nota: string | null; horizontal: boolean; videos: MaterialVideo[]; created_at: string;
};

const SITE = "https://juanandresromero.es";
const hoy = () => new Date().toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });
const tituloDeArchivo = (n: string) =>
  n.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
const slug = (n: string) => n.toLowerCase().replace(/\.[^.]+$/, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 60) || "video";

export default function MaterialAdmin({ token: t0, pin: p0, entregas: e0 }: { token: string; pin: string | null; entregas: Entrega[] }) {
  const [token, setToken] = useState(t0);
  const [pin, setPin] = useState(p0 ?? "");
  const [pinGuardado, setPinGuardado] = useState(p0);
  const [entregas, setEntregas] = useState(e0);
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  const [confirmLink, setConfirmLink] = useState(false);
  const link = `${SITE}/material/${token}`;

  const copiar = async () => {
    try { await navigator.clipboard.writeText(link); setMsg("Enlace copiado"); }
    catch { setMsg("Copia el enlace a mano"); }
  };

  const crear = (f: FormData) =>
    start(async () => {
      try {
        const data = {
          titulo: String(f.get("titulo") || ""), fecha: String(f.get("fecha") || hoy()),
          serie: String(f.get("serie") || ""), idea: String(f.get("idea") || ""),
          horizontal: f.get("horizontal") === "on",
        };
        const id = await crearEntregaAction(data);
        setEntregas((l) => [{ id, ...data, serie: data.serie || null, idea: data.idea || null, nota: null, videos: [], created_at: new Date().toISOString() }, ...l]);
        setMsg("Entrega creada. Ahora sube sus vídeos.");
      } catch (err) { setMsg((err as Error).message); }
    });

  const update = (id: number, patch: Partial<Entrega>) =>
    setEntregas((l) => l.map((e) => (e.id === id ? { ...e, ...patch } : e)));

  return (
    <div className={s.wrap}>
      <a href="/admin" className={s.back}>← Panel</a>
      <h1 className={s.h1}>Material JAR</h1>
      <p className={s.help}>Página privada para pasarle material a Juan Andrés. No sale en Google ni en el menú: solo la ve quien tenga este enlace.</p>

      <div className={s.juan}>
        <h2>Para Juan</h2>
        <p><span>Enlace</span><code>{link}</code></p>
        <p><span>Código</span><strong>{pinGuardado ?? "—"}</strong></p>
        <div className={s.row}>
          <a className={s.wa} href={`https://wa.me/?text=${encodeURIComponent(mensajeJuan(link, pinGuardado))}`} target="_blank" rel="noreferrer">Mandar a Juan por WhatsApp</a>
          <button type="button" className={s.btnGhost} onClick={async () => { try { await navigator.clipboard.writeText(mensajeJuan(link, pinGuardado)); setMsg("Copiado: enlace y código"); } catch { setMsg("Cópialo a mano"); } }}>Copiar enlace y código</button>
        </div>
      </div>

      <details className={s.mas}>
      <summary>Cambiar enlace o código</summary>
      <div className={s.linkBox}>
        <code>{link}</code>
        <div className={s.row}>
          <button type="button" onClick={copiar}>Copiar enlace</button>
          <a href={link} target="_blank" rel="noreferrer" className={s.btnGhost}>Abrir</a>
          {!confirmLink ? (
            <button type="button" className={s.btnGhost} onClick={() => setConfirmLink(true)}>Cambiar enlace…</button>
          ) : (
            <span className={s.confirm}>
              El enlace actual dejará de funcionar.
              <button type="button" onClick={() => start(async () => { setToken(await nuevoEnlaceAction()); setConfirmLink(false); setMsg("Enlace nuevo creado"); })}>Sí, cambiar</button>
              <button type="button" className={s.btnGhost} onClick={() => setConfirmLink(false)}>No</button>
            </span>
          )}
        </div>
      </div>
      <div className={s.linkBox}>
        <label htmlFor="pin-juan"><b>Código para Juan</b> {pinGuardado ? "· activo" : "· sin código (se abre solo con el enlace)"}</label>
        <div className={s.row}>
          <input id="pin-juan" value={pin} onChange={(x) => setPin(x.target.value)} placeholder="Escribe el código" maxLength={40} />
          <button type="button" onClick={() => start(async () => { const v = await guardarPinAction(pin); setPinGuardado(v); setPin(v ?? ""); setMsg(v ? "Código guardado. Juan lo escribirá una vez en su móvil." : "Código quitado"); })}>Guardar código</button>
          {pinGuardado && <button type="button" className={s.btnGhost} onClick={() => start(async () => { await guardarPinAction(""); setPinGuardado(null); setPin(""); setMsg("Código quitado"); })}>Quitar código</button>}
        </div>
      </div>
      </details>
      {msg && <p className={s.msg} role="status">{msg}</p>}

      <form action={crear} className={s.card}>
        <h2>Nueva entrega</h2>
        <div className={s.grid2}>
          <label>Título<input id="n-titulo" name="titulo" required placeholder="Entrevista CTN · Noviembre 2026" /></label>
          <label>Fecha<input id="n-fecha" name="fecha" defaultValue={hoy()} /></label>
          <label>Serie (opcional)<input id="n-serie" name="serie" placeholder="Todavía está pasando" /></label>
          <label>Idea / frase (opcional)<input id="n-idea" name="idea" /></label>
        </div>
        <label className={s.check}><input id="n-horizontal" type="checkbox" name="horizontal" /> Vídeos horizontales</label>
        <button type="submit" disabled={pending}>Crear entrega</button>
      </form>

      {entregas.map((e) => (
        <EntregaCard key={e.id} e={e} onChange={(p) => update(e.id, p)} onDelete={() => setEntregas((l) => l.filter((x) => x.id !== e.id))} setMsg={setMsg} />
      ))}
    </div>
  );
}

function EntregaCard({ e, onChange, onDelete, setMsg }: {
  e: Entrega; onChange: (p: Partial<Entrega>) => void; onDelete: () => void; setMsg: (m: string) => void;
}) {
  const [pending, start] = useTransition();
  const [progreso, setProgreso] = useState<string>("");
  const [borrar, setBorrar] = useState(false);

  const guardarVideos = (videos: MaterialVideo[]) => {
    onChange({ videos });
    start(async () => {
      try { await guardarVideosAction(e.id, videos); setMsg("Guardado"); }
      catch (err) { setMsg((err as Error).message); }
    });
  };

  const subir = async (files: FileList | null) => {
    if (!files?.length) return;
    const lista = Array.from(files).sort((a, b) => a.name.localeCompare(b.name, "es", { numeric: true }));
    let videos = [...e.videos];
    for (let i = 0; i < lista.length; i++) {
      const f = lista[i];
      try {
        const r = await upload(`material/${e.id}/${slug(f.name)}.${f.name.split(".").pop()?.toLowerCase() || "mp4"}`, f, {
          access: "public",
          handleUploadUrl: "/api/admin/material/upload",
          multipart: f.size > 20 * 1024 * 1024,
          onUploadProgress: (p) => setProgreso(`Subiendo ${i + 1} de ${lista.length} · ${f.name} · ${Math.round(p.percentage)}%`),
        });
        videos = [...videos, { titulo: tituloDeArchivo(f.name), url: r.url, nota: null, duracion: null }];
        onChange({ videos });
        await guardarVideosAction(e.id, videos);
      } catch (err) {
        setMsg(`No se pudo subir ${f.name}: ${(err as Error).message}`);
      }
    }
    setProgreso("");
    setMsg(`${lista.length} archivo(s) procesados`);
  };

  const mover = (i: number, d: number) => {
    const v = [...e.videos];
    const j = i + d;
    if (j < 0 || j >= v.length) return;
    [v[i], v[j]] = [v[j], v[i]];
    guardarVideos(v);
  };

  return (
    <div className={s.card}>
      <div className={s.grid2}>
        <label>Título<input id={`t-${e.id}`} value={e.titulo} onChange={(x) => onChange({ titulo: x.target.value })} /></label>
        <label>Fecha<input id={`f-${e.id}`} value={e.fecha} onChange={(x) => onChange({ fecha: x.target.value })} /></label>
        <label>Serie<input id={`s-${e.id}`} value={e.serie ?? ""} onChange={(x) => onChange({ serie: x.target.value })} /></label>
        <label>Idea<input id={`i-${e.id}`} value={e.idea ?? ""} onChange={(x) => onChange({ idea: x.target.value })} /></label>
      </div>
      <div className={s.row}>
        <label className={s.check}><input id={`h-${e.id}`} type="checkbox" checked={e.horizontal} onChange={(x) => onChange({ horizontal: x.target.checked })} /> Horizontales</label>
        <button type="button" disabled={pending} onClick={() => start(async () => {
          try { await guardarEntregaAction(e.id, { titulo: e.titulo, fecha: e.fecha, serie: e.serie ?? "", idea: e.idea ?? "", horizontal: e.horizontal }); setMsg("Entrega guardada"); }
          catch (err) { setMsg((err as Error).message); }
        })}>Guardar datos</button>
      </div>

      <label className={s.drop}>
        <input id={`up-${e.id}`} type="file" accept="video/*,image/jpeg,image/png,image/webp" multiple onChange={(x) => subir(x.target.files)} />
        <b>Subir vídeos</b><span>Elige uno o varios (se ordenan por nombre). Se quedan en este orden.</span>
      </label>
      {progreso && <p className={s.msg}>{progreso}</p>}

      <ol className={s.list}>
        {e.videos.map((v, i) => (
          <li key={i}>
            <span className={s.n}>{String(i + 1).padStart(2, "0")}</span>
            <input aria-label="Título del vídeo" id={`vt-${e.id}-${i}`} value={v.titulo} onChange={(x) => { const l = [...e.videos]; l[i] = { ...v, titulo: x.target.value }; onChange({ videos: l }); }} onBlur={() => guardarVideos(e.videos)} />
            {v.url ? <a href={v.url} target="_blank" rel="noreferrer">ver</a> : (
              <input aria-label="Nota" id={`vn-${e.id}-${i}`} className={s.nota} value={v.nota ?? ""} placeholder="Próximamente: nota" onChange={(x) => { const l = [...e.videos]; l[i] = { ...v, nota: x.target.value }; onChange({ videos: l }); }} onBlur={() => guardarVideos(e.videos)} />
            )}
            <button type="button" className={s.btnGhost} onClick={() => mover(i, -1)} aria-label="Subir">↑</button>
            <button type="button" className={s.btnGhost} onClick={() => mover(i, 1)} aria-label="Bajar">↓</button>
            <button type="button" className={s.btnGhost} onClick={() => guardarVideos(e.videos.filter((_, k) => k !== i))}>Quitar</button>
          </li>
        ))}
      </ol>
      <div className={s.row}>
        <button type="button" className={s.btnGhost} onClick={() => guardarVideos([...e.videos, { titulo: "Próximo capítulo", url: null, nota: "En montaje", duracion: null }])}>+ Añadir «Próximamente»</button>
        {!borrar ? (
          <button type="button" className={s.btnDanger} onClick={() => setBorrar(true)}>Borrar entrega…</button>
        ) : (
          <span className={s.confirm}>
            Se quita de la página (los vídeos siguen guardados).
            <button type="button" className={s.btnDanger} onClick={() => start(async () => { await borrarEntregaAction(e.id); onDelete(); })}>Sí, borrar</button>
            <button type="button" className={s.btnGhost} onClick={() => setBorrar(false)}>No</button>
          </span>
        )}
      </div>
    </div>
  );
}

function mensajeJuan(link: string, pin: string | null) {
  return `Juan, aquí tienes el material listo para ver:\n${link}${pin ? `\nCódigo: ${pin}` : ""}`;
}
