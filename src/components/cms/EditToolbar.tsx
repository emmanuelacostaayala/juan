"use client";

export default function EditToolbar({
  count,
  saving,
  message,
  onSave,
  onDiscard,
  onExit,
}: {
  count: number;
  saving: boolean;
  message: { ok: boolean; text: string } | null;
  onSave: () => void;
  onDiscard: () => void;
  onExit: () => void;
}) {
  return (
    <div data-cms-ui className="cms-bar" role="toolbar" aria-label="Modo edición">
      <div className="cms-bar__info">
        <span className="cms-bar__dot" aria-hidden="true" />
        <span className="cms-bar__title">Modo edición</span>
        <span className="cms-bar__hint">
          {message
            ? message.text
            : count
              ? `${count} ${count === 1 ? "cambio sin publicar" : "cambios sin publicar"}`
              : "Haz clic en un texto para escribir o en «Cambiar foto»"}
        </span>
      </div>
      <div className="cms-bar__actions">
        <button type="button" className="cms-bar__btn" onClick={onDiscard} disabled={!count || saving}>
          Descartar
        </button>
        <button
          type="button"
          className="cms-bar__btn cms-bar__btn--primary"
          onClick={onSave}
          disabled={!count || saving}
        >
          {saving ? "Publicando…" : "Publicar cambios"}
        </button>
        <button type="button" className="cms-bar__btn cms-bar__btn--ghost" onClick={onExit}>
          Salir
        </button>
      </div>
    </div>
  );
}
