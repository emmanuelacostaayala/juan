"use client";

import { EditableText } from "@/components/cms/Editable";

import Image from "next/image";
import Link from "next/link";

export default function Footer() {
  return (
    <footer className="site-footer">
      <section className="site-footer__main">
        <div className="container">
          <div className="site-footer__grid">
            <div className="site-footer__col">
              <h3 className="uppercase-tag">Navegación</h3>
              <ul className="site-footer__links">
                <li><Link href="/#sobre-mi">Sobre mí</Link></li>
                <li><Link href="/#larimar-city">Larimar City</Link></li>
                <li><Link href="/#clerhp">CLERHP</Link></li>
                <li><Link href="/#articulos-y-medios">Artículos & medios</Link></li>
                <li><Link href="/#podcast">Podcast</Link></li>
                <li><Link href="/#newsletter">Newsletter</Link></li>
                <li><Link href="/#contacto">Contacto</Link></li>
              </ul>
            </div>

            <div className="site-footer__col">
              <h3 className="uppercase-tag">Contacto</h3>
              <ul className="site-footer__links">
                <li><a href="mailto:info@juanandresromero.es">info@juanandresromero.es</a></li>
              </ul>
            </div>

            <div className="site-footer__col">
              <h3 className="uppercase-tag">Redes</h3>
              <ul className="site-footer__links">
                <li>
                  <a
                    href="https://www.instagram.com/juanandres_clerhp?igsh=MTI3emR1d2d0djNpcw%3D%3D&utm_source=qr"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Instagram
                  </a>
                </li>
                <li>
                  <a
                    href="https://www.linkedin.com/in/juan-andres-romero-hernandez?utm_source=share_via&utm_content=profile&utm_medium=member_ios"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    LinkedIn
                  </a>
                </li>
                <li>
                  <a
                    href="https://www.tiktok.com/@proximamentepodcast?_r=1&_t=ZS-95mW9C1Yw5s"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    TikTok
                  </a>
                </li>
                <li>
                  <a
                    href="https://x.com/ceo_clerhp?s=21"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    X
                  </a>
                </li>
                <li>
                  <a
                    href="https://youtube.com/@proximamentepodcast?si=zrACi4EgJD7SAwlH"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    YouTube
                  </a>
                </li>
                <li>
                  <a
                    href="https://open.spotify.com/show/1zrGBdSh888eF5xV2SOl8D?si=XtSbwc77SmeKh_Cx4VEKIg"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Spotify
                  </a>
                </li>
              </ul>
            </div>

            <div className="site-footer__col site-footer__col--legal">
              <h3 className="uppercase-tag">Legal</h3>
              <ul className="site-footer__links">
                <li><Link href="/privacidad">Política de privacidad</Link></li>
                <li><Link href="/aviso-legal">Aviso legal</Link></li>
                <li><Link href="/cookies">Cookies</Link></li>
              </ul>
            </div>
          </div>

          <div className="site-footer__wordmark-wrap">
            <Image
              src="/brand/jar-wordmark.png"
              alt="Juan Andrés Romero · Arquitecto"
              width={1000}
              height={135}
              priority={false}
              className="site-footer__wordmark-img"
            />
          </div>

          <div className="site-footer__bottom">
            <p>© {new Date().getFullYear()} Juan Andrés Romero. Todos los derechos reservados.</p>
            <p><EditableText id="pie.lema" multiline={false}>Construyendo futuro, creando legado.</EditableText></p>
          </div>
        </div>
      </section>

      <style jsx>{`
        .site-footer {
          background: var(--color-ink);
          color: var(--fg-on-dark);
          margin-top: auto;
        }

        .site-footer__main {
          padding-block: clamp(3rem, 6vw, 5rem) 2rem;
        }
        .site-footer__grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 2.5rem;
          padding-bottom: clamp(3rem, 8vw, 5rem);
          border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        }
        .site-footer__col h3 {
          color: rgba(255, 255, 255, 0.5);
          margin-bottom: 1rem;
        }
        .site-footer__links {
          display: flex;
          flex-direction: column;
          gap: 0.625rem;
        }
        .site-footer__links :global(a) {
          font-size: var(--fs-15);
          color: rgba(255, 255, 255, 0.82);
          transition: color 180ms var(--ease-out);
        }
        .site-footer__links :global(a:hover) {
          color: var(--color-accent);
        }

        .site-footer__wordmark-wrap {
          padding-block: clamp(2rem, 4vw, 3rem);
          text-align: center;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .site-footer__wordmark-wrap :global(.site-footer__wordmark-img) {
          display: block;
          width: 100%;
          height: auto;
          max-width: 320px;
          margin: 0 auto;
        }

        .site-footer__bottom {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 1rem;
          padding-top: 1.5rem;
          border-top: 1px solid rgba(255, 255, 255, 0.08);
          color: var(--fg-on-dark-muted);
          font-size: var(--fs-13);
        }

        @media (max-width: 900px) {
          .site-footer__grid {
            grid-template-columns: repeat(2, 1fr);
            gap: 2rem;
          }
          .site-footer__bottom {
            flex-direction: column;
            align-items: flex-start;
          }
        }
        @media (max-width: 560px) {
          .site-footer__grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </footer>
  );
}
