"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import {
  publishNewsletter,
  cancelScheduled,
  fixStuck,
  scheduleWelcome,
  cancelWelcomeVersion,
  saveWelcome,
  sendWelcomeToExisting,
  type PublishState,
  type WelcomeState,
  type WelcomeBroadcastState,
  type ScheduleActionState,
} from "@/app/actions/admin-newsletter";
import { ZONES, formatBoth, utcToZonedParts, zonedToUtc } from "@/lib/schedule-time";
import { logoutAdmin } from "@/app/actions/admin-auth";
import { TEMPLATES, getTemplate } from "@/lib/newsletter-templates";
import { personalize } from "@/lib/personalize";
import type { NewsletterStats } from "@/lib/newsletter-stats";
import EmeKey from "./EmeKey";

const initial: PublishState = { ok: false };
const initialWelcome: WelcomeState = { ok: false };
const initialBroadcast: WelcomeBroadcastState = { ok: false };
const initialCancel: ScheduleActionState = { ok: false };

type SendMode = "now" | "schedule" | "draft";

// PNG y fotos grandes: se reducen a JPG de máx. 2000 px antes de subir,
// para no pasar el límite de 4,5 MB por petición de Vercel y que el
// correo pese poco. GIF se sube tal cual (puede estar animado).
const SHRINK_OVER_BYTES = 1.5 * 1024 * 1024;
const MAX_SIDE = 2000;

async function shrinkImage(file: File): Promise<File> {
  if (file.type === "image/gif") return file;
  const isPng = file.type === "image/png" || /\.png$/i.test(file.name);
  if (!isPng && file.size <= SHRINK_OVER_BYTES) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale);
    const h = Math.round(bmp.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.fillStyle = "#ffffff"; // fondo para PNG con transparencia
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.88));
    if (!blob) return file;
    const base = file.name.replace(/\.[^.]+$/, "") || "imagen";
    return new File([blob], `${base}.jpg`, { type: "image/jpeg" });
  } catch {
    return file;
  }
}

// Opción extra del desplegable «Plantilla»: no es una publicación, edita el
// correo automático que reciben los nuevos suscriptores.
const WELCOME_ID = "welcome";
const PREVIEW_PERSON = { name: "Marta", lastName: "García López" };
const WELCOME_DESC =
  "Se envía automáticamente a cada persona que se suscribe. Al guardar no se manda nada a nadie: solo cambia lo que recibirán los próximos suscriptores.";

type Post = {
  id: number;
  slug: string;
  title: string;
  sent_at: Date | null;
  recipients_count: number | null;
  created_at: Date;
  scheduled_at: Date | null;
  sending_started_at: Date | null;
  body: string;
  cover_image_url: string | null;
};

function postStatus(p: Post): "sent" | "sending" | "scheduled" | "draft" {
  if (p.sent_at) return "sent";
  if (p.sending_started_at) return "sending";
  if (p.scheduled_at) return "scheduled";
  return "draft";
}

/* Mañana a las 10:00, hora de España: valor inicial del «Programar». */
function defaultSchedule(): { date: string; time: string } {
  const tomorrow = new Date(Date.now() + 24 * 3600_000);
  return { date: utcToZonedParts(tomorrow, "Europe/Madrid").date, time: "10:00" };
}

export default function AdminDashboard({
  email,
  subscribers,
  posts,
  stats,
  welcome,
  welcomeSentAt,
  welcomeVersions,
}: {
  email: string;
  subscribers: number;
  posts: Post[];
  stats: Record<number, NewsletterStats>;
  welcome: { subject: string; body: string };
  welcomeSentAt: string | null;
  welcomeVersions: { id: number; startsAt: string; subject: string; body: string }[];
}) {
  const [state, action, pending] = useActionState(publishNewsletter, initial);
  const [welcomeState, welcomeAction, welcomePending] = useActionState(
    saveWelcome,
    initialWelcome,
  );
  const [broadcastState, broadcastAction, broadcastPending] = useActionState(
    sendWelcomeToExisting,
    initialBroadcast,
  );
  const [confirmBroadcast, setConfirmBroadcast] = useState(false);
  const [cancelState, cancelAction, cancelPending] = useActionState(cancelScheduled, initialCancel);
  const [stuckState, stuckAction, stuckPending] = useActionState(fixStuck, initialCancel);
  const [confirmCancelId, setConfirmCancelId] = useState<number | null>(null);
  const [wSchedState, wSchedAction, wSchedPending] = useActionState(scheduleWelcome, initialCancel);
  const [wCancelState, wCancelAction, wCancelPending] = useActionState(cancelWelcomeVersion, initialCancel);
  const [mode, setMode] = useState<SendMode>("now");
  const [scheduleDate, setScheduleDate] = useState(() => defaultSchedule().date);
  const [scheduleTime, setScheduleTime] = useState(() => defaultSchedule().time);
  const [scheduleZone, setScheduleZone] = useState<string>("Europe/Madrid");
  const [editId, setEditId] = useState<number | null>(null);
  const composeRef = useRef<HTMLElement | null>(null);
  const [templateId, setTemplateId] = useState("blank");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  // Último texto guardado: el del servidor al cargar y, tras guardar, el del editor
  // (así el aviso de «cambios sin guardar» desaparece sin recargar la página).
  const [savedWelcome, setSavedWelcome] = useState(welcome);
  const lastSavedState = useRef(welcomeState);
  useEffect(() => {
    if (welcomeState !== lastSavedState.current) {
      lastSavedState.current = welcomeState;
      if (welcomeState.ok) setSavedWelcome({ subject: title.trim(), body: body.trim() });
    }
  }, [welcomeState, title, body]);
  const [coverImageUrl, setCoverImageUrl] = useState("");
  // Tras guardar los cambios de una publicación que se estaba editando, se vuelve a «Nueva».
  const lastPublishState = useRef(state);
  useEffect(() => {
    if (state !== lastPublishState.current) {
      lastPublishState.current = state;
      if (state.ok && state.updated) {
        setEditId(null);
        setTitle("");
        setBody("");
        setCoverImageUrl("");
        setMode("now");
      }
    }
  }, [state]);

  const scheduledWhen =
    mode === "schedule" ? zonedToUtc(scheduleDate, scheduleTime, scheduleZone) : null;
  const scheduledPosts = posts
    .filter((p) => postStatus(p) === "scheduled")
    .sort((a, b) => new Date(a.scheduled_at!).getTime() - new Date(b.scheduled_at!).getTime());

  // «Ver»: la publicación tal como llega al correo.
  const [viewing, setViewing] = useState<Post | null>(null);
  const [viewHtml, setViewHtml] = useState("");
  const [viewError, setViewError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const viewRef = useRef<HTMLDialogElement | null>(null);

  async function openView(p: Post) {
    setViewing(p);
    setViewHtml("");
    setViewError(null);
    setCopied(false);
    viewRef.current?.showModal();
    try {
      const res = await fetch("/api/admin/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: personalize(p.title, PREVIEW_PERSON),
          body: personalize(p.body, PREVIEW_PERSON),
          coverImageUrl: p.cover_image_url,
        }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setViewHtml((await res.json()).html ?? "");
    } catch {
      setViewError("No se ha podido abrir. Recarga la página; si te pide entrar, entra otra vez con el código.");
    }
  }

  async function copyView() {
    if (!viewing) return;
    try {
      await navigator.clipboard.writeText(`${viewing.title}\n\n${viewing.body}`);
      setCopied(true);
    } catch {
      setViewError("El navegador no ha dejado copiar el texto.");
    }
  }

  function startEditing(p: Post) {
    setTemplateId("blank");
    setEditId(p.id);
    setTitle(p.title);
    setBody(p.body);
    setCoverImageUrl(p.cover_image_url ?? "");
    if (p.scheduled_at) {
      const when = new Date(p.scheduled_at);
      const parts = utcToZonedParts(when, scheduleZone);
      setScheduleDate(parts.date);
      setScheduleTime(parts.time);
      setMode("schedule");
    } else {
      setMode("draft");
    }
    composeRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function stopEditing() {
    setEditId(null);
    setTitle("");
    setBody("");
    setCoverImageUrl("");
    setMode("now");
  }
  const [uploading, setUploading] = useState<"cover" | "inline" | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [previewHtml, setPreviewHtml] = useState<string>("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const debounceRef = useRef<number | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  const isWelcome = templateId === WELCOME_ID;
  // El botón de envío manda lo GUARDADO: si el editor tiene cambios, primero hay que guardar.
  const welcomeDirty =
    isWelcome && (title.trim() !== savedWelcome.subject || body.trim() !== savedWelcome.body);

  // Apply template content
  function applyTemplate(id: string) {
    setTemplateId(id);
    if (id === WELCOME_ID) {
      setTitle(savedWelcome.subject);
      setBody(savedWelcome.body);
      setCoverImageUrl("");
      return;
    }
    const tpl = getTemplate(id);
    setTitle(tpl.title);
    setBody(tpl.body);
  }

  // Debounced live preview
  useEffect(() => {
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(async () => {
      setPreviewLoading(true);
      try {
        const res = await fetch("/api/admin/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          // En la bienvenida, la vista previa muestra un suscriptor de ejemplo.
          // Todos los envíos se personalizan ({nombre}, {enlace_video}…).
          body: JSON.stringify({
            title: personalize(title, PREVIEW_PERSON),
            body: personalize(body, PREVIEW_PERSON),
            coverImageUrl,
          }),
        });
        if (res.ok) {
          const j = await res.json();
          setPreviewHtml(j.html ?? "");
        }
      } finally {
        setPreviewLoading(false);
      }
    }, 350);
    return () => {
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
    };
  }, [title, body, coverImageUrl, templateId]);

  async function uploadFile(original: File): Promise<string | null> {
    setUploadError(null);
    try {
      const file = await shrinkImage(original);
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/admin/upload", { method: "POST", body: fd });
      const j = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !j.url) {
        setUploadError(
          j.error ??
            (res.status === 413
              ? "La imagen pesa demasiado. Prueba con una más pequeña."
              : "Error subiendo imagen."),
        );
        return null;
      }
      return j.url;
    } catch {
      setUploadError("Error subiendo imagen. Inténtalo de nuevo.");
      return null;
    }
  }

  async function handleCoverUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setUploading("cover");
    const url = await uploadFile(f);
    setUploading(null);
    e.target.value = "";
    if (url) setCoverImageUrl(url);
  }

  async function handleInlineUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setUploading("inline");
    const url = await uploadFile(f);
    setUploading(null);
    e.target.value = "";
    if (!url) return;
    const ta = bodyRef.current;
    const md = `\n\n![${f.name.replace(/\.[^.]+$/, "")}](${url})\n\n`;
    if (ta) {
      const start = ta.selectionStart ?? body.length;
      const end = ta.selectionEnd ?? body.length;
      const next = body.slice(0, start) + md + body.slice(end);
      setBody(next);
      requestAnimationFrame(() => {
        ta.focus();
        const pos = start + md.length;
        ta.setSelectionRange(pos, pos);
      });
    } else {
      setBody((b) => b + md);
    }
  }

  return (
    <div className="admin">
      <header className="admin__top">
        <div>
          <p className="admin__hello">Sesión: <strong>{email}</strong></p>
          <h1 className="admin__title">Panel</h1>
        </div>
        <div className="admin__top-actions">
          <form action={logoutAdmin}>
            <button className="admin__logout" type="submit">Cerrar sesión</button>
          </form>
        </div>
      </header>

      <section className="admin__site">
        <div>
          <h2 className="admin__h2">La web</h2>
          <p className="admin__site-desc">Cambia textos, fotos y vídeos directamente sobre la página.</p>
        </div>
        <a className="admin__edit-site" href="/admin/editor">Editar la web →</a>
        <a className="admin__edit-site" href="/admin/material">Material JAR →</a>
        <a className="admin__edit-site" href="/admin/video">Vídeo exclusivo →</a>
      </section>

      <section className="admin__stats">
        <div className="admin__stat">
          <span className="admin__stat-num">{subscribers}</span>
          <span className="admin__stat-label">Suscriptores activos</span>
        </div>
        <div className="admin__stat">
          <span className="admin__stat-num">{posts.length}</span>
          <span className="admin__stat-label">Publicaciones totales</span>
        </div>
      </section>

      <section className="admin__compose" ref={composeRef}>
        <div className="admin__compose-head">
          <h2 className="admin__h2">
            {isWelcome ? "Mensaje de bienvenida" : editId ? "Editar publicación" : "Nueva publicación"}
          </h2>
          <label className="admin__tpl-select">
            <span>Plantilla</span>
            <select
              value={templateId}
              onChange={(e) => applyTemplate(e.target.value)}
            >
              {TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
              <option value={WELCOME_ID}>Mensaje de bienvenida</option>
            </select>
          </label>
        </div>
        <p className="admin__tpl-desc">
          {isWelcome ? WELCOME_DESC : getTemplate(templateId).description}
        </p>

        <div className="admin__split">
          <form action={isWelcome ? welcomeAction : action} className="admin__form">
            {!isWelcome && editId && (
              <div className="admin__editing">
                <span>Estás editando una publicación que aún no ha salido.</span>
                <button type="button" className="admin__link-btn admin__link-btn--muted" onClick={stopEditing}>
                  Dejar de editar
                </button>
              </div>
            )}
            {!isWelcome && editId && <input type="hidden" name="editId" value={editId} />}
            <label className="admin__label">
              <span>{isWelcome ? "Asunto" : "Título"}</span>
              <input
                name="title"
                type="text"
                required
                maxLength={140}
                placeholder={isWelcome ? "Ej. Gracias por suscribirte" : "Ej. Avances · Trimestre Q1"}
                className="admin__input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>

            {!isWelcome && (
            <div className="admin__label">
              <span>Imagen de portada <em className="admin__hint">(opcional, hasta 5 MB)</em></span>
              <input type="hidden" name="coverImageUrl" value={coverImageUrl} />
              {coverImageUrl ? (
                <div className="admin__cover-row">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={coverImageUrl} alt="Portada" className="admin__cover-thumb" />
                  <div className="admin__cover-actions">
                    <code className="admin__cover-url">{coverImageUrl.split("/").slice(-1)[0]}</code>
                    <button
                      type="button"
                      className="admin__link-btn"
                      onClick={() => setCoverImageUrl("")}
                    >
                      Quitar
                    </button>
                  </div>
                </div>
              ) : (
                <div className="admin__upload-row">
                  <label className="admin__file-btn">
                    {uploading === "cover" ? "Subiendo…" : "Subir portada"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                      hidden
                      onChange={handleCoverUpload}
                      disabled={uploading !== null}
                    />
                  </label>
                </div>
              )}
            </div>
            )}

            <label className="admin__label">
              <span>
                Contenido <em className="admin__hint">(Markdown: ## títulos · **negrita** · *cursiva* · [enlace](url) · &gt; cita · - listas · ![alt](url) imagen)</em>
              </span>
              <textarea
                ref={bodyRef}
                name="body"
                required
                rows={20}
                placeholder="Escribe en Markdown..."
                className="admin__textarea"
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
              <div className="admin__upload-row">
                <label className="admin__file-btn admin__file-btn--small">
                  {uploading === "inline" ? "Subiendo…" : "Insertar imagen en el cuerpo"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                    hidden
                    onChange={handleInlineUpload}
                    disabled={uploading !== null}
                  />
                </label>
              </div>
            </label>

            {uploadError && <p className="admin__error" role="alert">{uploadError}</p>}

            {isWelcome && (
              <p className="admin__hint">
                Escribe <code>{"{nombre}"}</code> o <code>{"{apellidos}"}</code> donde quieras los
                datos de cada suscriptor (p. ej. «Hola, {"{nombre}"}:»). La vista previa usa un
                ejemplo: {PREVIEW_PERSON.name} {PREVIEW_PERSON.lastName}. A quien no tenga nombre
                guardado le saldrá solo «Hola:». Para el vídeo exclusivo, usa{" "}
                <code>{"{enlace_video}"}</code> como enlace (p. ej. «[Ver el vídeo]({"{enlace_video}"})»):
                cada suscriptor recibe su enlace personal. «Bienvenido/a» se cambia solo a «Bienvenido» o
                «Bienvenida» según el nombre; si el nombre no lo deja claro, se queda «Bienvenido/a».
              </p>
            )}

            {isWelcome ? (
              <>
                {welcomeState.error && (
                  <p className="admin__error" role="alert">{welcomeState.error}</p>
                )}
                {welcomeState.ok && (
                  <p className="admin__success" role="status">
                    Mensaje de bienvenida guardado. Lo recibirán los próximos suscriptores.
                  </p>
                )}
                <button type="submit" className="admin__submit" disabled={welcomePending}>
                  {welcomePending ? "Guardando…" : "Guardar mensaje de bienvenida"}
                </button>

                <div className="admin__broadcast">
                  <p className="admin__broadcast-title">Programar un cambio de bienvenida</p>
                  <p className="admin__broadcast-text">
                    El texto de arriba pasará a ser la bienvenida desde el día y la hora que elijas.
                    Hasta entonces sigue la actual. Puedes dejar varias programadas (una por semana, por ejemplo).
                  </p>
                  <div className="admin__when-fields">
                    <label className="admin__label">
                      <span>Desde el día</span>
                      <input type="date" name="scheduleDate" className="admin__input"
                        value={scheduleDate} onChange={(e) => setScheduleDate(e.target.value)} />
                    </label>
                    <label className="admin__label">
                      <span>Hora</span>
                      <input type="time" name="scheduleTime" className="admin__input" step={300}
                        value={scheduleTime} onChange={(e) => setScheduleTime(e.target.value)} />
                    </label>
                    <label className="admin__label">
                      <span>Zona horaria</span>
                      <select name="scheduleZone" className="admin__input" value={scheduleZone}
                        onChange={(e) => setScheduleZone(e.target.value)}>
                        {ZONES.map((z) => (
                          <option key={z.id} value={z.id}>{z.label}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {(() => {
                    const w = zonedToUtc(scheduleDate, scheduleTime, scheduleZone);
                    return w ? <p className="admin__when-summary">Desde el {formatBoth(w)}.</p> : null;
                  })()}
                  {wSchedState.error && <p className="admin__error" role="alert">{wSchedState.error}</p>}
                  {wSchedState.ok && <p className="admin__success" role="status">Bienvenida programada.</p>}
                  <button type="submit" formAction={wSchedAction} className="admin__file-btn" disabled={wSchedPending}>
                    {wSchedPending ? "Programando…" : "Programar esta bienvenida"}
                  </button>
                  {welcomeVersions.length > 0 && (
                    <ul className="admin__list admin__wlist">
                      {welcomeVersions.map((v) => (
                        <li key={v.id} className="admin__item">
                          <div>
                            <p className="admin__item-title">{v.subject}</p>
                            <p className="admin__item-meta">Desde el {formatBoth(new Date(v.startsAt))}</p>
                          </div>
                          <div className="admin__item-actions">
                            <button type="button" className="admin__small-btn"
                              onClick={() => { setTitle(v.subject); setBody(v.body); }}>
                              Ver en el editor
                            </button>
                            <button type="submit" name="id" value={v.id} formAction={wCancelAction}
                              className="admin__link-btn" disabled={wCancelPending}>
                              Quitar
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  {wCancelState.error && <p className="admin__error" role="alert">{wCancelState.error}</p>}
                </div>

                <div className="admin__broadcast">
                  <p className="admin__broadcast-title">Suscriptores actuales</p>
                  <p className="admin__broadcast-text">
                    Envía el mensaje de bienvenida guardado a los {subscribers} suscriptor
                    {subscribers === 1 ? "" : "es"} activos de ahora. No se guarda como publicación.
                  </p>
                  {welcomeSentAt && (
                    <p className="admin__broadcast-text">
                      Ya se envió a los suscriptores actuales el{" "}
                      {new Date(welcomeSentAt).toLocaleString("es-ES")}.
                    </p>
                  )}
                  {broadcastState.error && (
                    <p className="admin__error" role="alert">{broadcastState.error}</p>
                  )}
                  {broadcastState.ok && (
                    <p className="admin__success" role="status">
                      Mensaje de bienvenida enviado a {broadcastState.recipients} suscriptor(es).
                    </p>
                  )}
                  {welcomeDirty ? (
                    <p className="admin__broadcast-text">
                      Tienes cambios sin guardar: guarda el mensaje antes de enviarlo.
                    </p>
                  ) : confirmBroadcast ? (
                    <div className="admin__broadcast-row">
                      <button
                        type="submit"
                        formAction={broadcastAction}
                        formNoValidate
                        className="admin__submit"
                        disabled={broadcastPending}
                        onClick={() => {
                          // Se oculta la confirmación al terminar el envío.
                          setTimeout(() => setConfirmBroadcast(false), 0);
                        }}
                      >
                        {broadcastPending
                          ? "Enviando…"
                          : `Sí, enviar a ${subscribers} suscriptor${subscribers === 1 ? "" : "es"}`}
                      </button>
                      <button
                        type="button"
                        className="admin__link-btn admin__link-btn--muted"
                        onClick={() => setConfirmBroadcast(false)}
                        disabled={broadcastPending}
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="admin__file-btn"
                      onClick={() => setConfirmBroadcast(true)}
                      disabled={broadcastPending || subscribers === 0}
                    >
                      {broadcastPending ? "Enviando…" : "Enviar a los suscriptores actuales"}
                    </button>
                  )}
                </div>
              </>
            ) : (
            <>
            <input type="hidden" name="mode" value={mode} />
            <fieldset className="admin__when">
              <legend className="admin__when-legend">¿Cuándo sale?</legend>
              <div className="admin__when-options">
                {([
                  ["now", "Enviar ahora"],
                  ["schedule", "Programar"],
                  ["draft", "Guardar borrador"],
                ] as [SendMode, string][]).map(([id, label]) => (
                  <label key={id} className={`admin__when-opt ${mode === id ? "is-on" : ""}`}>
                    <input
                      type="radio"
                      name="modeRadio"
                      value={id}
                      checked={mode === id}
                      onChange={() => setMode(id)}
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>

              {mode === "schedule" && (
                <div className="admin__when-fields">
                  <label className="admin__label">
                    <span>Día</span>
                    <input
                      type="date"
                      name="scheduleDate"
                      className="admin__input"
                      required
                      value={scheduleDate}
                      onChange={(e) => setScheduleDate(e.target.value)}
                    />
                  </label>
                  <label className="admin__label">
                    <span>Hora</span>
                    <input
                      type="time"
                      name="scheduleTime"
                      className="admin__input"
                      required
                      step={300}
                      value={scheduleTime}
                      onChange={(e) => setScheduleTime(e.target.value)}
                    />
                  </label>
                  <label className="admin__label">
                    <span>Zona horaria</span>
                    <select
                      name="scheduleZone"
                      className="admin__input"
                      value={scheduleZone}
                      onChange={(e) => setScheduleZone(e.target.value)}
                    >
                      {ZONES.map((z) => (
                        <option key={z.id} value={z.id}>{z.label}</option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              {mode === "schedule" && (
                <p className="admin__when-summary">
                  {scheduledWhen
                    ? scheduledWhen.getTime() < Date.now() + 60_000
                      ? "Esa hora ya ha pasado: elige una hora futura."
                      : `Saldrá el ${formatBoth(scheduledWhen)} (puede tardar hasta ~10 min).`
                    : "Elige día y hora."}
                </p>
              )}
            </fieldset>

            {state.error && <p className="admin__error" role="alert">{state.error}</p>}
            {state.ok && (
              <p className="admin__success" role="status">
                {state.scheduledAt
                  ? `Programada: saldrá el ${formatBoth(new Date(state.scheduledAt))}.`
                  : state.pending
                    ? `Enviando: ya ha llegado a ${state.recipients ?? 0}. El resto sale solo, 10 cada 15 minutos.`
                    : state.recipients
                    ? `Publicación enviada a ${state.recipients} suscriptor(es).`
                    : state.updated
                      ? "Cambios guardados."
                      : "Publicación guardada como borrador."}
              </p>
            )}

            <button type="submit" className="admin__submit" disabled={pending}>
              {pending
                ? mode === "now" ? "Enviando…" : "Guardando…"
                : mode === "now"
                  ? `Enviar ahora a ${subscribers} suscriptor${subscribers === 1 ? "" : "es"}`
                  : mode === "schedule"
                    ? editId ? "Guardar y programar" : "Programar envío"
                    : editId ? "Guardar como borrador" : "Guardar borrador"}
            </button>
            </>
            )}
          </form>

          <aside className="admin__preview">
            <div className="admin__preview-head">
              <span className="admin__preview-tag">Preview</span>
              {previewLoading && <span className="admin__preview-status">actualizando…</span>}
            </div>
            <iframe
              title="Preview del email"
              srcDoc={previewHtml}
              className="admin__preview-frame"
              sandbox=""
            />
          </aside>
        </div>
      </section>

      <section className="admin__posts">
        <h2 className="admin__h2">Programadas</h2>
        {cancelState.error && <p className="admin__error" role="alert">{cancelState.error}</p>}
        {scheduledPosts.length === 0 ? (
          <p className="admin__empty">No hay ninguna newsletter programada.</p>
        ) : (
          <ul className="admin__list">
            {scheduledPosts.map((p) => (
              <li key={p.id} className="admin__item">
                <div>
                  <p className="admin__item-title">{p.title}</p>
                  <p className="admin__item-meta">Sale el {formatBoth(new Date(p.scheduled_at!))}</p>
                </div>
                <div className="admin__item-actions">
                  {confirmCancelId === p.id ? (
                    <form action={cancelAction} className="admin__item-actions">
                      <input type="hidden" name="id" value={p.id} />
                      <button type="submit" className="admin__link-btn" disabled={cancelPending}>
                        {cancelPending ? "Cancelando…" : "Sí, cancelar el envío"}
                      </button>
                      <button
                        type="button"
                        className="admin__link-btn admin__link-btn--muted"
                        onClick={() => setConfirmCancelId(null)}
                      >
                        No
                      </button>
                    </form>
                  ) : (
                    <>
                      <button type="button" className="admin__small-btn" onClick={() => startEditing(p)}>
                        Editar / cambiar hora
                      </button>
                      <button
                        type="button"
                        className="admin__link-btn"
                        onClick={() => setConfirmCancelId(p.id)}
                      >
                        Cancelar envío
                      </button>
                    </>
                  )}
                  <span className="admin__badge is-scheduled">Programada</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="admin__posts">
        <h2 className="admin__h2">Publicaciones</h2>
        <EmeKey />
        {stuckState.error && <p className="admin__error" role="alert">{stuckState.error}</p>}
        {stuckState.ok && <p className="admin__success" role="status">Hecho.</p>}
        {posts.length === 0 ? (
          <p className="admin__empty">Aún no has publicado nada.</p>
        ) : (
          <ul className="admin__list">
            {posts.map((p) => (
              <li key={p.id} className="admin__item">
                <div>
                  <p className="admin__item-title">{p.title}</p>
                  <p className="admin__item-meta">
                    {p.sent_at
                      ? `Enviado · ${new Date(p.sent_at).toLocaleString("es-ES", { timeZone: "Europe/Madrid" })} (España) · ${p.recipients_count ?? 0} destinatarios`
                      : p.sending_started_at
                        ? `Enviándose por tandas de 10 cada 15 minutos · ${p.recipients_count ?? 0} enviados`
                        : p.scheduled_at
                          ? `Programada · ${formatBoth(new Date(p.scheduled_at))}`
                          : `Borrador · ${new Date(p.created_at).toLocaleString("es-ES", { timeZone: "Europe/Madrid" })} (España)`}
                  </p>
                  {p.sent_at && (
                    <p className="admin__item-meta">
                      {stats[p.id]
                        ? `Aperturas (aprox.): ${stats[p.id].opens} · Personas que han pulsado un enlace: ${stats[p.id].clicks}`
                        : "Sin medición: se envió antes de activarla"}
                    </p>
                  )}
                  {p.sent_at && (stats[p.id]?.links.length ?? 0) > 0 && (
                    <p className="admin__item-meta">
                      {stats[p.id].links.slice(0, 5).map((l) => `${l.link}: ${l.n}`).join(" · ")}
                    </p>
                  )}
                </div>
                <div className="admin__item-actions">
                  {postStatus(p) === "sending" &&
                    Date.now() - new Date(p.sending_started_at!).getTime() > 30 * 60_000 && (
                    <form action={stuckAction} className="admin__item-actions">
                      <input type="hidden" name="id" value={p.id} />
                      <button type="submit" name="what" value="retry" className="admin__small-btn" disabled={stuckPending}>
                        {stuckPending ? "Enviando…" : "Reintentar envío"}
                      </button>
                      <button type="submit" name="what" value="draft" className="admin__link-btn" disabled={stuckPending}>
                        Pasar a borrador
                      </button>
                    </form>
                  )}
                  <button type="button" className="admin__small-btn" onClick={() => openView(p)}>
                    Ver
                  </button>
                  {postStatus(p) === "draft" && (
                    <button type="button" className="admin__small-btn" onClick={() => startEditing(p)}>
                      Editar / programar
                    </button>
                  )}
                  <span className={`admin__badge is-${postStatus(p)}`}>
                    {{ sent: "Enviado", sending: "Enviando", scheduled: "Programada", draft: "Borrador" }[postStatus(p)]}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <dialog
        ref={viewRef}
        className="admin__view"
        aria-label="Publicación"
        onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
        onClose={() => setViewing(null)}
      >
        <div className="admin__view-head">
          <p className="admin__item-title">{viewing?.title}</p>
          <div className="admin__item-actions">
            <button type="button" className="admin__small-btn" onClick={copyView}>
              {copied ? "Copiado" : "Copiar texto"}
            </button>
            <button type="button" className="admin__small-btn" onClick={() => viewRef.current?.close()}>
              Cerrar
            </button>
          </div>
        </div>
        {viewError && <p className="admin__error" role="alert">{viewError}</p>}
        {!viewError && !viewHtml && <p className="admin__empty">Abriendo…</p>}
        {viewHtml && (
          <iframe title="Publicación tal como llega al correo" srcDoc={viewHtml} className="admin__view-frame" sandbox="" />
        )}
      </dialog>

      <style jsx>{`
        .admin__view {
          width: min(760px, calc(100vw - 2rem));
          height: min(860px, calc(100dvh - 2rem));
          margin: auto;
          padding: 0;
          border: none;
          border-radius: var(--radius-md);
          background: var(--color-white);
          color: var(--color-ink);
        }
        .admin__view[open] {
          display: flex;
          flex-direction: column;
        }
        .admin__view::backdrop { background: rgba(0,0,0,0.5); }
        .admin__view-head {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 1rem;
          padding: 1rem 1.25rem;
          border-bottom: 1px solid rgba(0,0,0,0.1);
        }
        .admin__view-frame {
          flex: 1;
          width: 100%;
          border: none;
        }
        .admin {
          max-width: 1240px;
          margin: 0 auto;
          padding: clamp(2rem, 5vw, 4rem) clamp(1rem, 4vw, 2rem);
          color: var(--color-ink);
        }
        .admin__top {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 1rem;
          margin-bottom: 2.5rem;
        }
        .admin__hello {
          font-size: var(--fs-13);
          color: var(--fg-muted);
          margin: 0 0 0.25rem;
          letter-spacing: 0.04em;
          text-transform: uppercase;
        }
        .admin__title {
          font-family: var(--font-display);
          font-size: clamp(var(--fs-36), 5vw, var(--fs-52));
          font-weight: 500;
          letter-spacing: -0.03em;
          margin: 0;
        }
        .admin__logout {
          background: transparent;
          border: 1px solid rgba(0,0,0,0.15);
          padding: 0.5rem 0.875rem;
          border-radius: var(--radius-sm);
          font-size: var(--fs-13);
          letter-spacing: 0.04em;
          text-transform: uppercase;
          cursor: pointer;
          transition: background 180ms var(--ease-out);
        }
        .admin__logout:hover { background: rgba(0,0,0,0.05); }
        .admin__top-actions {
          display: flex;
          align-items: center;
          gap: 0.75rem;
        }
        .admin__edit-site {
          background: #111;
          color: #fff;
          padding: 0.5rem 1rem;
          border-radius: var(--radius-sm);
          font-size: var(--fs-13);
          letter-spacing: 0.04em;
          text-transform: uppercase;
          text-decoration: none;
          transition: background 180ms var(--ease-out);
        }
        .admin__edit-site:hover { background: #408cff; }
        .admin__site {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 1rem;
          flex-wrap: wrap;
          padding: 1.25rem 1.5rem;
          margin-bottom: 2rem;
          border: 1px solid rgba(0,0,0,0.12);
          border-radius: var(--radius-sm);
        }
        .admin__site-desc {
          margin-top: 0.25rem;
          opacity: 0.7;
          font-size: var(--fs-14, 0.875rem);
        }
        .admin__site .admin__edit-site {
          padding: 0.75rem 1.25rem;
        }
        .admin__stats {
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          gap: 1rem;
          margin-bottom: 3rem;
        }
        .admin__stat {
          padding: 1.25rem 1.5rem;
          background: var(--color-cream);
          border-radius: var(--radius-md);
          display: flex;
          flex-direction: column;
          gap: 0.25rem;
        }
        .admin__stat-num {
          font-family: var(--font-display);
          font-size: var(--fs-44);
          font-weight: 500;
          letter-spacing: -0.03em;
          line-height: 1;
        }
        .admin__stat-label {
          font-size: var(--fs-13);
          color: var(--fg-muted);
          letter-spacing: 0.04em;
          text-transform: uppercase;
        }
        .admin__h2 {
          font-family: var(--font-display);
          font-size: var(--fs-24);
          font-weight: 500;
          margin: 0 0 1rem;
        }
        .admin__compose {
          margin-bottom: 3rem;
        }
        .admin__compose-head {
          display: flex;
          justify-content: space-between;
          align-items: flex-end;
          gap: 1rem;
          margin-bottom: 0.25rem;
          flex-wrap: wrap;
        }
        .admin__tpl-select {
          display: flex;
          flex-direction: column;
          gap: 0.4rem;
          font-size: var(--fs-13);
          font-weight: 500;
          letter-spacing: 0.02em;
        }
        .admin__tpl-select select {
          padding: 0.5rem 0.75rem;
          border: 1px solid rgba(0,0,0,0.12);
          border-radius: var(--radius-sm);
          font-family: var(--font-sans);
          font-size: var(--fs-14);
          background: var(--color-white);
          color: var(--color-ink);
          min-width: 220px;
        }
        .admin__tpl-desc {
          margin: 0 0 1.5rem;
          font-size: var(--fs-13);
          color: var(--fg-muted);
          font-style: italic;
        }
        .admin__split {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
          gap: 1.5rem;
        }
        @media (max-width: 1000px) {
          .admin__split { grid-template-columns: 1fr; }
        }
        .admin__form {
          display: flex;
          flex-direction: column;
          gap: 1.25rem;
        }
        .admin__label {
          display: flex;
          flex-direction: column;
          gap: 0.5rem;
          font-size: var(--fs-13);
          font-weight: 500;
          letter-spacing: 0.02em;
        }
        .admin__hint {
          font-size: var(--fs-13);
          font-weight: 400;
          font-style: normal;
          color: var(--fg-muted);
          letter-spacing: 0;
          text-transform: none;
        }
        .admin__input,
        .admin__textarea {
          padding: 0.875rem 1rem;
          border: 1px solid rgba(0,0,0,0.12);
          border-radius: var(--radius-sm);
          font-family: var(--font-sans);
          font-size: var(--fs-15);
          background: var(--color-white);
          color: var(--color-ink);
          outline: none;
          transition: border-color 180ms var(--ease-out);
        }
        .admin__textarea {
          resize: vertical;
          line-height: 1.55;
          font-family: Menlo, Monaco, Consolas, "Courier New", monospace;
          font-size: 14px;
          min-height: 360px;
        }
        .admin__input:focus,
        .admin__textarea:focus {
          border-color: var(--color-ink);
        }
        .admin__check {
          display: flex;
          gap: 0.5rem;
          align-items: center;
          font-size: var(--fs-13);
          color: var(--fg-muted);
          cursor: pointer;
        }
        .admin__error { color: #c0392b; font-size: var(--fs-13); margin: 0; }
        .admin__success { color: #14855e; font-size: var(--fs-13); margin: 0; }
        .admin__upload-row {
          display: flex;
          gap: 0.5rem;
          align-items: center;
          margin-top: 0.5rem;
        }
        .admin__file-btn {
          display: inline-flex;
          align-items: center;
          padding: 0.625rem 1rem;
          background: var(--color-cream);
          color: var(--color-ink);
          border-radius: var(--radius-sm);
          font-size: var(--fs-13);
          font-weight: 500;
          letter-spacing: 0.04em;
          text-transform: uppercase;
          cursor: pointer;
          transition: background 180ms var(--ease-out);
          border: 1px solid rgba(0,0,0,0.08);
        }
        .admin__file-btn:hover { background: rgba(0,0,0,0.05); }
        .admin__file-btn--small { font-size: 11px; padding: 0.4rem 0.75rem; letter-spacing: 0.06em; }
        .admin__cover-row {
          display: flex;
          gap: 0.875rem;
          align-items: flex-start;
          padding: 0.75rem;
          background: var(--color-cream);
          border-radius: var(--radius-sm);
        }
        .admin__cover-thumb {
          width: 96px;
          height: 96px;
          object-fit: cover;
          border-radius: var(--radius-sm);
        }
        .admin__cover-actions {
          display: flex;
          flex-direction: column;
          gap: 0.4rem;
          font-size: var(--fs-13);
          flex: 1;
          min-width: 0;
        }
        .admin__cover-url {
          font-family: Menlo, Monaco, Consolas, monospace;
          font-size: 12px;
          color: var(--fg-muted);
          word-break: break-all;
        }
        .admin__link-btn {
          background: none;
          border: none;
          padding: 0;
          color: #c0392b;
          font-size: var(--fs-13);
          cursor: pointer;
          align-self: flex-start;
          text-decoration: underline;
        }
        .admin__submit {
          align-self: flex-start;
          padding: 1rem 2rem;
          background: var(--color-ink);
          color: var(--color-white);
          border-radius: var(--radius-sm);
          font-size: var(--fs-14);
          font-weight: 600;
          letter-spacing: 0.04em;
          text-transform: uppercase;
        }
        .admin__submit:disabled { opacity: 0.6; }
        .admin__broadcast {
          margin-top: 1rem;
          padding: 1.25rem;
          background: var(--color-cream);
          border-radius: var(--radius-md);
          display: flex;
          flex-direction: column;
          gap: 0.6rem;
          align-items: flex-start;
        }
        .admin__broadcast-title {
          margin: 0;
          font-size: var(--fs-13);
          font-weight: 600;
          letter-spacing: 0.04em;
          text-transform: uppercase;
        }
        .admin__broadcast-text {
          margin: 0;
          font-size: var(--fs-13);
          color: var(--fg-muted);
        }
        .admin__broadcast-row {
          display: flex;
          gap: 1rem;
          align-items: center;
        }
        .admin__link-btn--muted { color: var(--fg-muted); align-self: center; }

        .admin__preview {
          display: flex;
          flex-direction: column;
          gap: 0.5rem;
          position: sticky;
          top: 1rem;
          align-self: start;
        }
        .admin__preview-head {
          display: flex;
          justify-content: space-between;
          align-items: center;
        }
        .admin__preview-tag {
          font-size: var(--fs-13);
          font-weight: 500;
          letter-spacing: 0.02em;
        }
        .admin__preview-status {
          font-size: 11px;
          color: var(--fg-muted);
          letter-spacing: 0.04em;
          text-transform: uppercase;
        }
        .admin__preview-frame {
          width: 100%;
          height: 640px;
          border: 1px solid rgba(0,0,0,0.08);
          border-radius: var(--radius-md);
          background: #f6f4ef;
        }

        .admin__list { display: flex; flex-direction: column; gap: 0.5rem; }
        .admin__item {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 1rem;
          padding: 1rem 1.25rem;
          border: 1px solid rgba(0,0,0,0.08);
          border-radius: var(--radius-md);
          background: var(--color-white);
        }
        .admin__item-title { margin: 0; font-weight: 500; font-size: var(--fs-16); }
        .admin__item-meta {
          margin: 0.25rem 0 0;
          font-size: var(--fs-13);
          color: var(--fg-muted);
        }
        .admin__badge {
          font-size: 11px;
          font-weight: 600;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          padding: 0.25rem 0.6rem;
          border-radius: var(--radius-pill);
        }
        .admin__badge.is-sent { background: #def4e8; color: #14855e; }
        .admin__badge.is-draft { background: #f1efeb; color: #888; }
        .admin__badge.is-scheduled { background: #e3eeff; color: #0657c9; }
        .admin__badge.is-sending { background: #fff4d6; color: #8a6100; }
        .admin__item-actions { display: flex; align-items: center; gap: 0.9rem; flex-wrap: wrap; justify-content: flex-end; }
        .admin__small-btn {
          background: transparent;
          border: 1px solid rgba(0,0,0,0.18);
          border-radius: var(--radius-sm);
          padding: 0.4rem 0.75rem;
          font-size: var(--fs-13);
          cursor: pointer;
        }
        .admin__small-btn:hover { background: rgba(0,0,0,0.05); }
        .admin__posts + .admin__posts { margin-top: 2.5rem; }
        .admin__broadcast .admin__when-fields { width: 100%; }
        .admin__wlist { width: 100%; }
        .admin__editing {
          display: flex;
          justify-content: space-between;
          gap: 1rem;
          padding: 0.75rem 1rem;
          background: #e3eeff;
          border-radius: var(--radius-md);
          font-size: var(--fs-13);
        }
        .admin__when {
          border: 1px solid rgba(0,0,0,0.1);
          border-radius: var(--radius-md);
          padding: 1rem 1.25rem 1.25rem;
          margin: 0;
          display: flex;
          flex-direction: column;
          gap: 0.9rem;
        }
        .admin__when-legend {
          padding: 0 0.4rem;
          font-size: var(--fs-13);
          font-weight: 600;
          letter-spacing: 0.04em;
          text-transform: uppercase;
        }
        .admin__when-options { display: flex; gap: 0.5rem; flex-wrap: wrap; }
        .admin__when-opt {
          display: flex;
          align-items: center;
          gap: 0.4rem;
          padding: 0.55rem 0.9rem;
          border: 1px solid rgba(0,0,0,0.15);
          border-radius: var(--radius-pill);
          font-size: var(--fs-14);
          cursor: pointer;
        }
        .admin__when-opt.is-on { border-color: var(--color-ink); background: var(--color-ink); color: var(--color-white); }
        .admin__when-opt input { accent-color: #0678ff; }
        .admin__when-fields {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
          gap: 0.75rem;
        }
        .admin__when-summary { margin: 0; font-size: var(--fs-14); font-weight: 600; color: #0657c9; }
        .admin__empty { color: var(--fg-muted); }
      `}</style>
    </div>
  );
}
