import { ArrowDown, ArrowUpRight, Check } from "lucide-react";
import { DeviceGallery, ProductPreview } from "./device-gallery";
import { Laptop, LaptopCapture, Phone } from "./devices";
import { ReelPlayer } from "./footage";
import { publicSchema } from "./public-metadata";
import { SiteFooter, SiteHeader } from "./site-chrome";
import type { Vertical } from "./verticals";

export function VerticalPage({ vertical }: { vertical: Vertical }) {
  const real = vertical.slug === "pizzerias";
  const schema = publicSchema(`/para/${vertical.slug}`, `Reels para ${vertical.plural.toLowerCase()}`, vertical.intro);
  return (
    <div className="lp-root">
      <SiteHeader vertical={vertical} />
      <main id="main-content" tabIndex={-1}>
        <section className="lp-vertical-hero lp-wrap">
          <div className="lp-vertical-copy">
            <h1>{vertical.title} <em>{vertical.accent}</em></h1>
            <p>{vertical.intro}</p>
            <div className="lp-actions">
              <a className="lp-button lp-button-dark" href="/auth/register">Crear mi cuenta <ArrowUpRight size={16} aria-hidden="true" /></a>
              <a className="lp-button lp-button-light" href="#revision">Ver ejemplo <ArrowDown size={16} aria-hidden="true" /></a>
            </div>
          </div>
          <figure className="lp-vertical-feature">
            {real ? (
              <div className="lp-vertical-devices">
                <Laptop kind="graphite"><LaptopCapture view="studio" alt="Estudio con el reel de Pizzeria Fuoco Lento" hero /></Laptop>
                <Phone><ReelPlayer /></Phone>
              </div>
            ) : <ProductPreview view="studio" vertical={vertical} />}
            <figcaption>{real ? "Pizzeria Fuoco Lento · Metraje real de un negocio de ejemplo" : "Ejemplo ilustrativo"}</figcaption>
          </figure>
        </section>

        <section id="revision" className="lp-section lp-vertical-story">
          <div className="lp-wrap">
            <div className="lp-section-intro">
              <h2>Del carrete a <em>una pieza que puedes revisar.</em></h2>
              <p>{real ? "El caso de Fuoco Lento parte de una grabación real en cocina." : "Ejemplo ilustrativo"}</p>
            </div>
            <div className="lp-vertical-columns">
              <div><h3>Lo que complica el montaje</h3><ul>{vertical.problems.map((item) => <li key={item}>{item}</li>)}</ul></div>
              <div><h3>Ideas de reels</h3><ul>{vertical.reels.map((item) => <li key={item}>{item}</li>)}</ul></div>
              <div><h3>Reglas de edición</h3><ul>{vertical.rules.map((item) => <li key={item}><Check size={18} aria-hidden="true" />{item}</li>)}</ul></div>
            </div>
          </div>
        </section>

        <section id="flujo" className="lp-workflow lp-section">
          <div className="lp-wrap">
            <div className="lp-section-intro">
              <h2>Así pasa un reel <em>por el estudio.</em></h2>
              <p>Reúne las tomas de tu negocio, revisa el montaje y reutiliza tu criterio en la próxima pieza.</p>
            </div>
            <DeviceGallery vertical={vertical} />
          </div>
        </section>

        <section className="lp-close lp-section">
          <div className="lp-wrap">
            <h2>Empieza con <em>tu próximo lote.</em></h2>
            <a className="lp-button lp-button-dark" href="/auth/register">Crear mi cuenta <ArrowUpRight size={16} aria-hidden="true" /></a>
          </div>
        </section>
      </main>
      <SiteFooter vertical={vertical} />
      {real && <script src="/landing/footage.js" defer />}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }} />
    </div>
  );
}
