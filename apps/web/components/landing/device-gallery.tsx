/* eslint-disable @next/next/no-img-element -- The landing serves pre-encoded WebP assets. */
import { Clapperboard, Film, ListChecks, MessageSquare, PanelsTopLeft } from "lucide-react";
import { Laptop, LaptopCapture, Phone } from "./devices";
import { pizza, type Vertical } from "./verticals";

const views = [
  { id: "overview", label: "Panel", icon: PanelsTopLeft },
  { id: "studio", label: "Estudio", icon: Clapperboard },
  { id: "rules", label: "Reglas", icon: ListChecks },
  { id: "chat", label: "Chat", icon: MessageSquare },
] as const;

type View = (typeof views)[number]["id"];

export function ProductPreview({ view, vertical }: { view: View; vertical: Vertical }) {
  const active = views.find(({ id }) => id === view)!;
  return (
    <div className="lp-preview">
      <div className="lp-preview-top"><active.icon size={16} aria-hidden="true" /> {active.label} <span>{vertical.name}</span></div>
      <div className="lp-preview-body">
        {view === "overview" && <>
          <strong>Tomas del lote</strong>
          <ul>{vertical.shots.map((shot) => <li key={shot}><Film size={16} aria-hidden="true" />{shot}</li>)}</ul>
        </>}
        {view === "studio" && <>
          <strong>{vertical.reels[0]}</strong>
          <ol className="lp-preview-timeline">{vertical.shots.map((shot, index) => (
            <li key={shot}><span aria-hidden="true">0{index + 1}</span>{shot}</li>
          ))}</ol>
        </>}
        {view === "rules" && <>
          <strong>Criterio editorial</strong>
          <ul>{vertical.rules.map((rule) => <li key={rule}><ListChecks size={16} aria-hidden="true" />{rule}</li>)}</ul>
        </>}
        {view === "chat" && <>
          <strong>Corrección sobre el montaje</strong>
          <blockquote>{vertical.chat}</blockquote>
          <p>Guarda la corrección como regla si quieres aplicarla a los siguientes reels.</p>
        </>}
      </div>
    </div>
  );
}

export function DeviceGallery({ vertical = pizza }: { vertical?: Vertical }) {
  const real = vertical.slug === "pizzerias";
  const descriptions = {
    overview: `Reúne y ordena las tomas del lote, como «${vertical.shots[0]}».`,
    studio: `Ve el montaje de «${vertical.reels[0]}», pide cambios y aprueba la versión cuando esté lista.`,
    rules: vertical.rules[0],
    chat: `Pide una corrección sobre la pieza: «${vertical.chat}»`,
  };
  return (
    <fieldset className="lp-gallery">
      <legend className="lp-visually-hidden">Pasos en el estudio</legend>
      <div className="lp-gallery-header">
        <div className="lp-view-options">
          {views.map(({ id, label }, index) => (
            <div key={id}>
              <input type="radio" name="lp-gallery-view" id={`lp-view-${id}`} aria-controls={`lp-panel-${id}`} defaultChecked={index === 0} />
              <label htmlFor={`lp-view-${id}`}><span aria-hidden="true">{index + 1}</span>{label}</label>
            </div>
          ))}
        </div>
        <p>{real ? "Ejemplo · Pizzeria Fuoco Lento" : "Ejemplo ilustrativo"}</p>
      </div>

      {views.map(({ id, label }) => (
        <div className="lp-gallery-panel" key={id} id={`lp-panel-${id}`} data-view={id}>
          <p className="lp-gallery-description">{descriptions[id]}</p>
          {real ? (
            <div className="lp-gallery-devices">
              <div className="lp-gallery-laptop"><Laptop kind="graphite">
                <LaptopCapture view={id} alt={`${label} de Pizzeria Fuoco Lento en el portátil`} />
              </Laptop></div>
              <div className="lp-gallery-phone"><Phone>
                <img
                  src={`/landing/${id}-mobile.webp`}
                  srcSet={`/landing/${id}-mobile-small.webp 195w, /landing/${id}-mobile.webp 390w`}
                  sizes="(max-width: 640px) 19vw, (max-width: 1100px) 15vw, 160px"
                  alt={`${label} de Pizzeria Fuoco Lento en el móvil`}
                  width={390} height={844} loading="lazy" decoding="async"
                />
              </Phone></div>
            </div>
          ) : <ProductPreview view={id} vertical={vertical} />}
        </div>
      ))}
    </fieldset>
  );
}
