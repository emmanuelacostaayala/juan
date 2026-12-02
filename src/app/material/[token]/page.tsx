import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import { COOKIE_PASE, getMaterialPin, getMaterialToken, listEntregas, paseMaterial, tokensMatch } from "@/lib/material";
import Puerta from "../Puerta";
import Player from "../Player";
import s from "../material.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Material JAR",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  openGraph: { title: "Material JAR", description: "Material audiovisual listo para ver." },
};

export default async function MaterialPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const real = await getMaterialToken().catch(() => null);
  if (!real || !tokensMatch(token, real)) notFound();
  const pin = await getMaterialPin();
  const pase = (await cookies()).get(COOKIE_PASE)?.value ?? "";
  const bloqueada = !!pin && !tokensMatch(pase, paseMaterial(real, pin));
  const entregas = bloqueada ? [] : await listEntregas();
  const ultima = entregas[0];

  return (
    <div className={s.page}>
      <header className={s.hero}>
        <div className={s.wrap} style={{ paddingBottom: 0 }}>
          <div className={s.eyebrow}>
            <span><b>JAR</b> · Juan Andrés Romero</span>
            <span>Marca personal · Material audiovisual</span>
          </div>
          <h1 className={s.title}>
            Material JAR
            <span>{ultima ? `Última: ${ultima.serie || ultima.titulo}` : "Entregas"}</span>
          </h1>
          {entregas.length > 0 && (
            <nav className={s.chips} aria-label="Entregas">
              {entregas.map((e) => (
                <a key={e.id} className={s.chip} href={`#entrega-${e.id}`}>{e.serie || e.titulo}</a>
              ))}
            </nav>
          )}
          <p className={s.lede}>Aquí va llegando el material listo para ver. Cada entrega tiene su fecha; la más reciente sale primero.</p>
        </div>
      </header>
      <main className={s.wrap}>
        {bloqueada && <Puerta token={token} />}
        {!bloqueada && entregas.length === 0 && <div className={s.empty}>Todavía no hay entregas.</div>}
        {entregas.map((e, k) => {
          const listos = e.videos.filter((v) => v.url).length;
          const imgs = e.videos.filter((v) => esImagen(v.url)).length;
          const soloImgs = imgs > 0 && imgs === listos;
          return (
            <section key={e.id} id={`entrega-${e.id}`} className={s.section}>
              {e.serie && (
                <div className={s.serie}>
                  <small>Serie documental</small>
                  <h2>{e.serie}</h2>
                  {e.idea && <p>{e.idea}</p>}
                </div>
              )}
              <div className={s.bar}>
                <div>
                  <small>{e.fecha}{k === 0 ? " · Nueva" : ""}</small>
                  <h3>{e.titulo}</h3>
                </div>
                <small>{listos} {soloImgs ? (listos === 1 ? "lámina" : "láminas") : imgs > 0 ? "piezas" : listos === 1 ? "vídeo" : "vídeos"}{e.nota ? ` · ${e.nota}` : ""}</small>
              </div>
              <div className={`${s.grid} ${soloImgs ? s.gridImg : e.horizontal ? s.gridH : ""}`}>
                {e.videos.map((v, i) => (
                  <article key={i} className={s.card}>
                    <div className={`${s.frame} ${esImagen(v.url) ? s.frameImg : ""}`}>
                      <span className={s.num}>{String(i + 1).padStart(2, "0")}</span>
                      {v.url && esImagen(v.url) ? (
                        <a href={v.url} target="_blank" rel="noreferrer" aria-label={`Ver ${v.titulo} en grande`}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={v.url} alt={v.titulo} loading="lazy" />
                        </a>
                      ) : v.url ? (
                        <Player src={v.url} label={v.titulo} />
                      ) : (
                        <div className={s.soon}><b>PRÓXIMAMENTE</b><span>{v.nota || "En montaje"}</span></div>
                      )}
                    </div>
                    <h4>{v.titulo}</h4>
                    {v.duracion && <p>{v.duracion}</p>}
                  </article>
                ))}
              </div>
            </section>
          );
        })}
        <footer className={s.footer}><span>MATERIAL JAR</span><span>Página privada · solo con enlace</span></footer>
      </main>
    </div>
  );
}

function esImagen(url: string | null) {
  return !!url && /\.(jpe?g|png|webp)(\?|#|$)/i.test(url);
}
