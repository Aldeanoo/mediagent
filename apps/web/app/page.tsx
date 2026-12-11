/* eslint-disable @next/next/no-img-element -- The landing serves pre-encoded WebP assets. */
import type { Metadata } from "next";
import { Fraunces } from "next/font/google";
import { ArrowDown, ArrowRight, ArrowUpRight, Check, Clapperboard, Film, PanelsTopLeft, Terminal } from "lucide-react";
import { DeviceGallery } from "@/components/landing/device-gallery";
import { Laptop, LaptopCapture, Phone } from "@/components/landing/devices";
import { OvenReveal, ReelPlayer } from "@/components/landing/footage";
import { isMockMode } from "@/lib/env";
import "@/components/landing/landing.css";

const italicFont = Fraunces({ subsets: ["latin"], style: "italic", weight: "500", variable: "--lp-font-italic", display: "swap" });

const description =
  "Convierte los vídeos de tu local en reels y una web. Revisa en 720p, pide cambios en español y guarda tu criterio para el siguiente montaje.";

export const metadata: Metadata = {
  title: "Marketing OS · Reels y web para tu negocio",
  description,
  openGraph: {
    title: "Marketing OS · Reels y web para tu negocio",
    description,
    locale: "es_ES",
    type: "website",
  },
  twitter: { card: "summary" },
  other: { "page-type": "software", "site-kind": "software" },
};

const stages = [
  ["Material", "Elige la carpeta de tus tomas. Los originales se quedan intactos."],
  ["Vista previa 720p", "Revisa un primer montaje ligero antes de exportar."],
  ["Corrección", "Pide el cambio en español sobre la versión que estás viendo."],
  ["Regla aprendida", "Guarda esa indicación para que guíe los próximos montajes."],
  ["Final 4K", "Aprueba la pieza para exportar desde los originales, hasta 4K."],
];

function Brand() {
  return (
    <a className="lp-brand" href="#inicio" translate="no">
      <svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="currentColor" />
        <path d="M8 21.5V10.5l8 6.5 8-6.5v11M12 21.5V18m8 3.5V18" fill="none" stroke="#fff9f0" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>Marketing OS</span>
    </a>
  );
}

function ExampleLabel() {
  return (
    <span className="lp-example">
      <span>Ejemplo</span>
      <span translate="no">Pizzeria Fuoco Lento</span>
    </span>
  );
}

function CraftSeal() {
  return (
    <div className="lp-seal" aria-hidden="true">
      <svg viewBox="0 0 100 100" width="100" height="100">
        <defs>
          <path id="lp-seal-track" d="M 50,50 m -35,0 a 35,35 0 1,1 70,0 a 35,35 0 1,1 -70,0" />
        </defs>
        <circle cx="50" cy="50" r="48" fill="none" stroke="currentColor" strokeOpacity=".24" />
        <circle cx="50" cy="50" r="27" fill="none" stroke="currentColor" strokeOpacity=".24" />
        <text>
          <textPath href="#lp-seal-track" textLength="213">
            RODADO EN COCINA · METRAJE REAL ·
          </textPath>
        </text>
      </svg>
      <Clapperboard size={20} />
    </div>
  );
}

export default function LandingPage() {
  const mock = isMockMode();

  return (
    <div className={`lp-root ${italicFont.variable}`}>
      <a className="lp-skip" href="#main-content">Saltar al contenido principal</a>
      <header id="inicio" className="lp-header lp-wrap">
        <Brand />
        <nav className="lp-nav" aria-label="Navegación principal">
          <a href="#flujo">Cómo funciona</a>
          <a href="#revision">El ejemplo</a>
          <a href="#accesos">Accesos</a>
        </nav>
        <a className="lp-button lp-button-dark lp-header-action" href="/auth/login">
          Entrar <ArrowUpRight size={15} aria-hidden="true" />
        </a>
      </header>

      <main id="main-content" tabIndex={-1}>
        <section className="lp-hero lp-wrap" aria-labelledby="lp-title">
          <div className="lp-hero-copy">
            <h1 id="lp-title">De tu cocina al reel final, <em>sin perder tu oficio.</em></h1>
            <p>Convierte los vídeos de tu local en reels y&nbsp;web que aprenden de cada corrección.</p>
            <div className="lp-actions">
              <a className="lp-button lp-button-dark" href="/auth/register">
                Crear cuenta gratis <ArrowUpRight size={16} aria-hidden="true" />
              </a>
              <a className="lp-button lp-button-light" href={mock ? "/app" : "#revision"}>
                {mock ? "Explorar demo: Fuoco Lento" : "Ver el ejemplo"}
                {mock ? <ArrowUpRight size={16} aria-hidden="true" /> : <ArrowDown size={16} aria-hidden="true" />}
              </a>
            </div>
          </div>

          <div className="lp-hero-stage">
            <svg className="lp-connections" viewBox="0 0 1200 480" preserveAspectRatio="none" aria-hidden="true">
              <path d="M92 154C92 260 219 273 320 273M1091 341c-16 58-91 45-168 45" />
              <circle cx="320" cy="273" r="3" />
              <circle cx="923" cy="386" r="3" />
            </svg>
            <div className="lp-callout lp-callout-preview">
              <span className="lp-callout-icon"><Film size={16} aria-hidden="true" /></span>
              <div><strong>Vista previa 720p</strong><span>Lista para revisar</span></div>
            </div>
            <CraftSeal />
            <div className="lp-hero-laptop">
              <Laptop kind="silver">
                <LaptopCapture view="studio" alt="Estudio de Marketing OS con la segunda revisión del reel del ejemplo" hero />
              </Laptop>
            </div>
            <div className="lp-hero-phone">
              <Phone>
                <ReelPlayer />
              </Phone>
            </div>
            <div className="lp-callout lp-callout-final">
              <span className="lp-callout-icon"><Check size={16} aria-hidden="true" /></span>
              <div><strong>Versión 2 · Final listo</strong><span>Desde los originales</span></div>
            </div>
          </div>
          <div className="lp-hero-index">
            <ExampleLabel />
            <span className="lp-index-reel"><span lang="it">Dal banco al forno</span> <span aria-hidden="true">/</span> Reel vertical</span>
          </div>
        </section>

        <section id="flujo" className="lp-workflow lp-section" aria-labelledby="lp-flow-title">
          <div className="lp-wrap">
            <div className="lp-section-intro">
              <h2 id="lp-flow-title">De la toma <em>al máster.</em></h2>
              <p>Revisa, corrige y aprueba desde un portátil Windows, un MacBook o el móvil. Cada versión guarda su propio historial.</p>
            </div>
            <ol className="lp-stages">
              {stages.map(([title, detail], index) => (
                <li key={title}>
                  <span className="lp-stage-number" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                  <h3>{title}</h3>
                  <p>{detail}</p>
                </li>
              ))}
            </ol>
            <DeviceGallery />
          </div>
        </section>

        <section id="revision" className="lp-story lp-section" aria-labelledby="lp-story-title">
          <div className="lp-wrap">
            <div className="lp-section-intro">
              <h2 id="lp-story-title">La próxima vez, <em>empieza por el horno.</em></h2>
              <p>Una corrección sobre la primera versión cambió el arranque del reel y quedó guardada como regla para el siguiente.</p>
            </div>
            <div className="lp-oven">
              <OvenReveal />
              <div className="lp-oven-copy">
                <ExampleLabel />
                <blockquote>«Empieza con la pizza entrando al horno.»</blockquote>
                <p>Corrección sobre la versión 1</p>
              </div>
            </div>
            <div className="lp-edit">
              <div className="lp-edit-frames">
                <figure>
                  <img src="/landing/revision-1.webp" width="640" height="320" alt="Manos estirando la masa sobre el banco de cocina" loading="lazy" decoding="async" />
                  <figcaption>V1 · Masa en el banco</figcaption>
                </figure>
                <figure>
                  <img src="/landing/revision-2.webp" width="640" height="320" alt="Una pala lleva la pizza al horno de leña encendido" loading="lazy" decoding="async" />
                  <figcaption>V2 · Pizza al horno</figcaption>
                </figure>
              </div>
              <div className="lp-rule">
                <span className="lp-rule-icon"><Check size={18} aria-hidden="true" /></span>
                <div>
                  <h3>Regla aprendida</h3>
                  <p>Si el lote incluye ese plano, abre el reel de proceso con la pizza entrando al horno en los primeros 3 segundos.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="accesos" className="lp-access lp-section" aria-labelledby="lp-access-title">
          <div className="lp-wrap">
            <div className="lp-section-intro">
              <h2 id="lp-access-title">Tres formas de usar <em>Marketing OS.</em></h2>
              <p>Tu material, tus revisiones y tus reglas comparten el mismo historial.</p>
            </div>
            <div className="lp-entry-list">
              <article className="lp-entry">
                <div className="lp-entry-heading"><Terminal size={24} aria-hidden="true" /><h3>Repositorio con tu agente</h3></div>
                <div><p>Conecta tu agente por MCP y usa la CLI para vincular el equipo que renderiza desde tus archivos.</p>
                  <code translate="no">pnpm --filter @mos/mcp start</code></div>
                <a className="lp-text-link" href="https://github.com/Aldeanoo/Deskathon-Marketing">Ver repositorio <ArrowUpRight size={16} aria-hidden="true" /></a>
              </article>
              <article className="lp-entry">
                <div className="lp-entry-heading"><PanelsTopLeft size={24} aria-hidden="true" /><h3>Aplicación web</h3></div>
                <p>Abre el estudio en el navegador para revisar vídeos, gestionar el calendario o preparar la web de tu local.</p>
                <a className="lp-text-link" href={mock ? "/app" : "/auth/login"}>Abrir aplicación web <ArrowUpRight size={16} aria-hidden="true" /></a>
              </article>
              <article className="lp-entry">
                <div className="lp-entry-heading"><Clapperboard size={24} aria-hidden="true" /><h3>Panel de Deska</h3></div>
                <div>
                  <p>Revisa la pieza junto al agente de escritorio. El panel guarda tu decisión en local para que el agente la aplique.</p>
                  <code translate="no">apps/deska-panel</code>
                </div>
                <a className="lp-text-link" href="https://www.deska.dev/docs/panel-debugging">Ver guía del panel <ArrowUpRight size={16} aria-hidden="true" /></a>
              </article>
            </div>
          </div>
        </section>

        <section className="lp-close lp-section" aria-labelledby="lp-close-title">
          <div className="lp-wrap">
            <h2 id="lp-close-title">Empieza con lo <em>que ya grabas.</em></h2>
            <a className="lp-button lp-button-dark" href="/auth/register">
              Crear mi cuenta <ArrowRight size={16} aria-hidden="true" />
            </a>
          </div>
        </section>
      </main>

      <footer className="lp-footer lp-wrap">
        <Brand />
        <p>Negocio ficticio, metraje real.</p>
        <ExampleLabel />
      </footer>
      <script src="/landing/footage.js" defer />
    </div>
  );
}
