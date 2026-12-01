"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { canEditSite, saveContent } from "@/app/actions/site-content";
import EditToolbar from "./EditToolbar";

type Ctx = {
  /** Contenido publicado + cambios sin guardar. */
  get: (key: string) => string | undefined;
  editing: boolean;
  setDraft: (key: string, value: string | null) => void;
  draftCount: number;
};

const ContentContext = createContext<Ctx>({
  get: () => undefined,
  editing: false,
  setDraft: () => {},
  draftCount: 0,
});

export function useSiteContent() {
  return useContext(ContentContext);
}

/** Lee un valor editable con su texto/imagen por defecto. */
export function useContentValue(key: string, fallback: string) {
  const { get } = useSiteContent();
  return get(key) ?? fallback;
}

const EDIT_PARAM = "editar";

export default function ContentProvider({
  initial,
  children,
}: {
  initial: Record<string, string>;
  children: React.ReactNode;
}) {
  const [published, setPublished] = useState(initial);
  const [draft, setDraftState] = useState<Record<string, string | null>>({});
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => setPublished(initial), [initial]);

  // El modo edición se activa con ?editar=1 y solo si hay sesión de /admin.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has(EDIT_PARAM)) return;
    let cancelled = false;
    canEditSite()
      .then((ok) => {
        if (cancelled) return;
        if (ok) setEditing(true);
        else window.location.href = "/admin/login?next=editor";
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("cms-editing", editing);
    if (!editing) return;
    // En modo edición los enlaces no navegan: un clic es para editar.
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t || t.closest("[data-cms-ui]")) return;
      const a = t.closest("a");
      if (a) e.preventDefault();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [editing]);

  const get = useCallback(
    (key: string) => {
      if (key in draft) return draft[key] ?? undefined;
      return published[key];
    },
    [draft, published],
  );

  const setDraft = useCallback(
    (key: string, value: string | null) => {
      setDraftState((d) => {
        const current = published[key] ?? null;
        const next = { ...d };
        if (value === current) delete next[key];
        else next[key] = value;
        return next;
      });
      setMessage(null);
    },
    [published],
  );

  const draftCount = Object.keys(draft).length;

  // Aviso al cerrar la pestaña con cambios sin guardar.
  useEffect(() => {
    if (!draftCount) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [draftCount]);

  async function save() {
    if (!draftCount || saving) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await saveContent(draft);
      if (res.ok) {
        setPublished((p) => {
          const next = { ...p };
          for (const [k, v] of Object.entries(draft)) {
            if (v === null) delete next[k];
            else next[k] = v;
          }
          return next;
        });
        setDraftState({});
        setMessage({ ok: true, text: "Publicado. Ya se ve en la web." });
      } else {
        setMessage({ ok: false, text: res.error });
      }
    } catch {
      setMessage({ ok: false, text: "No se pudo guardar. Revisa la conexión." });
    } finally {
      setSaving(false);
    }
  }

  function discard() {
    setDraftState({});
    setMessage(null);
  }

  function exit() {
    if (draftCount && !window.confirm("Tienes cambios sin publicar. ¿Salir y perderlos?")) return;
    setDraftState({});
    window.location.href = "/admin";
  }

  const value = useMemo<Ctx>(
    () => ({ get, editing, setDraft, draftCount }),
    [get, editing, setDraft, draftCount],
  );

  return (
    <ContentContext.Provider value={value}>
      {children}
      {editing && (
        <EditToolbar
          count={draftCount}
          saving={saving}
          message={message}
          onSave={save}
          onDiscard={discard}
          onExit={exit}
        />
      )}
    </ContentContext.Provider>
  );
}
