import type { VideoStats } from "@/lib/video-stats";

/* Reproducciones del vídeo exclusivo activo (cuenta suscriptores distintos). */
export default function VideoStatsPanel({ title, stats }: { title: string; stats: VideoStats }) {
  const t = stats.totals;
  const card = (n: number, label: string, sub?: string) => (
    <div style={{ background: "#f3f3f3", borderRadius: 10, padding: "1rem 1.25rem" }}>
      <div style={{ fontSize: "1.8rem", fontWeight: 700 }}>{n}</div>
      <div style={{ fontSize: 12, letterSpacing: "0.08em", textTransform: "uppercase", color: "#555" }}>{label}</div>
      {sub && <div style={{ fontSize: 12, color: "#888", marginTop: 4 }}>{sub}</div>}
    </div>
  );
  const fecha = (iso: string) =>
    new Date(iso).toLocaleString("es-ES", { timeZone: "Europe/Madrid", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const pct = t.open.unique ? Math.round((t.play.unique / t.open.unique) * 100) : 0;

  return (
    <section style={{ maxWidth: 820, margin: "0 auto", padding: "0 1.5rem 5rem", color: "#111", fontFamily: "var(--font-sans)" }}>
      <h2 style={{ fontSize: "1.5rem", fontWeight: 700, margin: "2rem 0 0.25rem" }}>Reproducciones</h2>
      <p style={{ color: "#555", margin: "0 0 1rem" }}>{title} · cuenta suscriptores distintos (hora de España).</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
        {card(t.unlock.unique, "Confirmaron código")}
        {card(t.open.unique, "Abrieron el vídeo", `${t.open.total} visitas`)}
        {card(t.play.unique, "Le dieron a play", `${pct}% de los que abrieron`)}
        {card(t.complete.unique, "Lo vieron entero")}
      </div>

      <h3 style={{ fontSize: "1.1rem", fontWeight: 700, margin: "2rem 0 0.5rem" }}>Por día</h3>
      {stats.byDay.length ? (
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead><tr style={{ textAlign: "left", color: "#666" }}><th style={{ padding: 6 }}>Día</th><th>Abrieron</th><th>Play</th><th>Enteros</th></tr></thead>
          <tbody>
            {stats.byDay.map((d) => (
              <tr key={d.day} style={{ borderTop: "1px solid #eee" }}>
                <td style={{ padding: 6 }}>{d.day.split("-").reverse().join("/")}</td><td>{d.opens}</td><td>{d.plays}</td><td>{d.completes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p style={{ color: "#888" }}>Todavía no hay datos.</p>}

      <h3 style={{ fontSize: "1.1rem", fontWeight: 700, margin: "2rem 0 0.5rem" }}>Quién lo ha visto</h3>
      {stats.viewers.length ? (
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead><tr style={{ textAlign: "left", color: "#666" }}><th style={{ padding: 6 }}>Suscriptor</th><th>Primera vez</th><th>Última</th><th>Visitas</th><th>Play</th><th>Entero</th></tr></thead>
          <tbody>
            {stats.viewers.map((v) => (
              <tr key={v.email} style={{ borderTop: "1px solid #eee" }}>
                <td style={{ padding: 6 }}>{v.email}</td><td>{fecha(v.first)}</td><td>{fecha(v.last)}</td><td>{v.opens}</td><td>{v.played ? "✓" : "—"}</td><td>{v.completed ? "✓" : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p style={{ color: "#888" }}>Todavía nadie.</p>}
    </section>
  );
}
