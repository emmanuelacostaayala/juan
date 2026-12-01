"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import Image, { type ImageProps } from "next/image";
import { useSiteContent } from "./ContentProvider";

type TextTag = "span" | "p" | "h1" | "h2" | "h3" | "h4" | "div" | "strong" | "em" | "li";

/**
 * Texto editable. Fuera del modo edición pinta el texto tal cual; dentro,
 * se puede hacer clic y escribir encima, como en Wix.
 *
 *   <EditableText id="hero.cita" as="p" className="...">Texto por defecto</EditableText>
 */
export function EditableText({
  id,
  children,
  as = "span",
  className,
  style,
  multiline = true,
  label,
}: {
  id: string;
  children: string;
  as?: TextTag;
  className?: string;
  style?: CSSProperties;
  /** Permite saltos de línea con Intro (por defecto sí). */
  multiline?: boolean;
  /** Nombre que se ve al pasar el ratón en modo edición. */
  label?: string;
}) {
  const { get, editing, setDraft } = useSiteContent();
  const fallback = children;
  const value = get(id) ?? fallback;
  const ref = useRef<HTMLElement | null>(null);
  const Tag = as as "span";

  // En modo edición el texto lo controla el navegador (contentEditable);
  // solo lo reescribimos si cambia desde fuera (p. ej. «Descartar»).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!editing || !el) return;
    if (document.activeElement !== el && el.innerText !== value) el.innerText = value;
  }, [editing, value]);

  const mergedStyle: CSSProperties | undefined = value.includes("\n")
    ? { whiteSpace: "pre-line", ...style }
    : style;

  if (!editing) {
    return (
      <Tag className={className} style={mergedStyle}>
        {value}
      </Tag>
    );
  }

  return (
    <Tag
      ref={ref}
      className={className}
      style={{ whiteSpace: "pre-line", ...style }}
      data-cms-text={label ?? "Texto"}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck
      onKeyDown={(e) => {
        if (e.key === "Enter" && !multiline) {
          e.preventDefault();
          (e.currentTarget as HTMLElement).blur();
        }
        if (e.key === "Escape") {
          (e.currentTarget as HTMLElement).innerText = value;
          (e.currentTarget as HTMLElement).blur();
        }
      }}
      onBlur={(e) => {
        const text = e.currentTarget.innerText.replace(/ /g, " ").replace(/\n{3,}/g, "\n\n").trim();
        setDraft(id, text === fallback ? null : text);
      }}
    />
  );
}

/** Reduce la foto en el navegador para que suba rápido (y quepa en 5 MB). */
async function shrinkImage(file: File, maxSide = 2400): Promise<File> {
  if (file.type === "image/gif" || file.size < 900_000) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.86));
    if (!blob) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return file;
  }
}

export async function uploadSiteImage(file: File): Promise<string> {
  const small = await shrinkImage(file);
  const fd = new FormData();
  fd.append("file", small);
  fd.append("folder", "web");
  const res = await fetch("/api/admin/upload", { method: "POST", body: fd });
  const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !data.url) throw new Error(data.error || "No se pudo subir la imagen.");
  return data.url;
}

/** Sigue la posición en pantalla de un elemento (para los botones flotantes). */
function useFloatingPos(target: React.RefObject<HTMLElement | null>, corner: "left" | "right") {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const el = target.current;
      if (el) {
        const r = el.getBoundingClientRect();
        // Debajo de la cabecera fija (≈ 80 px) y solo si queda sitio dentro del elemento.
        const top = Math.max(r.top + 12, 92);
        const visible = r.bottom - top > 56 && top < window.innerHeight - 120 && r.width > 30;
        setPos((p) => {
          if (!visible) return p === null ? p : null;
          const left = corner === "left" ? r.left + 12 : Math.max(r.right - 190, r.left + 12);
          return p && p.top === top && p.left === left ? p : { top, left };
        });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, corner]);
  return pos;
}

/** Botón flotante «Cambiar imagen» pegado a la esquina de un elemento. */
function ImageButton({
  target,
  onPick,
  busy,
  label,
}: {
  target: React.RefObject<HTMLElement | null>;
  onPick: (f: File) => void;
  busy: boolean;
  label: string;
}) {
  const pos = useFloatingPos(target, "left");
  const input = useRef<HTMLInputElement | null>(null);
  if (!pos) return null;
  return createPortal(
    <div data-cms-ui className="cms-imgbtn" style={{ top: pos.top, left: pos.left }}>
      <button type="button" onClick={() => input.current?.click()} disabled={busy}>
        {busy ? "Subiendo…" : `Cambiar ${label}`}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onPick(f);
          e.target.value = "";
        }}
      />
    </div>,
    document.body,
  );
}

/** Hook para hacer editable cualquier imagen ya existente (img, fondo, etc.). */
export function useEditableImage(id: string, fallback: string) {
  const { get, editing, setDraft } = useSiteContent();
  const src = get(id) ?? fallback;
  const [busy, setBusy] = useState(false);
  const pick = async (f: File) => {
    setBusy(true);
    try {
      const url = await uploadSiteImage(f);
      setDraft(id, url === fallback ? null : url);
    } catch (err) {
      window.alert((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { src, editing, busy, pick };
}

/**
 * Imagen editable: en modo edición aparece «Cambiar imagen» encima.
 *   <EditableImage id="hero.foto" src={images.heroPool} alt="" className="..." />
 */
export function EditableImage({
  id,
  src: fallback,
  label = "imagen",
  ...imgProps
}: { id: string; src: string; label?: string } & Omit<
  React.ImgHTMLAttributes<HTMLImageElement>,
  "src"
>) {
  const { src, editing, busy, pick } = useEditableImage(id, fallback);
  const ref = useRef<HTMLImageElement | null>(null);
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
      <img ref={ref} src={src} {...imgProps} data-cms-img={editing ? "" : undefined} />
      {editing && <ImageButton target={ref} onPick={pick} busy={busy} label={label} />}
    </>
  );
}

/** Para fondos u otros casos: pinta el botón sobre un elemento cualquiera. */
export function EditableImageButton({
  id,
  fallback,
  target,
  label = "imagen",
}: {
  id: string;
  fallback: string;
  target: React.RefObject<HTMLElement | null>;
  label?: string;
}) {
  const { editing, busy, pick } = useEditableImage(id, fallback);
  if (!editing) return null;
  return <ImageButton target={target} onPick={pick} busy={busy} label={label} />;
}

/** Saca el id de un vídeo de YouTube de un enlace (o lo deja si ya es un id). */
export function youtubeId(input: string): string | null {
  const t = input.trim();
  if (/^[\w-]{11}$/.test(t)) return t;
  const m = t.match(/(?:youtu\.be\/|v=|\/embed\/|\/shorts\/|\/live\/)([\w-]{11})/);
  return m ? m[1] : null;
}

/**
 * Botón flotante para valores que no se ven como texto (un vídeo de YouTube,
 * un enlace…). Pide el valor nuevo con una ventanita.
 */
export function EditableValueButton({
  id,
  fallback,
  target,
  label,
  question,
  parse,
}: {
  id: string;
  fallback: string;
  target: React.RefObject<HTMLElement | null>;
  label: string;
  question: string;
  /** Convierte lo escrito en el valor a guardar; null = no válido. */
  parse?: (input: string) => string | null;
}) {
  const { get, editing, setDraft } = useSiteContent();
  const pos = useFloatingPos(target, "right");
  if (!editing || !pos) return null;
  const current = get(id) ?? fallback;
  return createPortal(
    <div data-cms-ui className="cms-imgbtn" style={{ top: pos.top, left: pos.left }}>
      <button
        type="button"
        onClick={() => {
          const answer = window.prompt(question, current);
          if (answer === null) return;
          const v = parse ? parse(answer) : answer.trim();
          if (!v) {
            window.alert("No lo he entendido. Revisa el enlace y prueba otra vez.");
            return;
          }
          setDraft(id, v === fallback ? null : v);
        }}
      >
        {label}
      </button>
    </div>,
    document.body,
  );
}

/** Igual que EditableImage pero para las fotos que usan next/image. */
export function EditableNextImage({
  id,
  src: fallback,
  label = "imagen",
  ...props
}: { id: string; src: string; label?: string } & Omit<ImageProps, "src">) {
  const { src, editing, busy, pick } = useEditableImage(id, fallback);
  const ref = useRef<HTMLImageElement | null>(null);
  return (
    <>
      {/* eslint-disable-next-line jsx-a11y/alt-text */}
      <Image ref={ref} src={src} {...props} data-cms-img={editing ? "" : undefined} />
      {editing && <ImageButton target={ref} onPick={pick} busy={busy} label={label} />}
    </>
  );
}
