/* eslint-disable @next/next/no-img-element -- The landing serves pre-encoded WebP assets. */
import { Laptop, LaptopCapture, Phone } from "./devices";

const views = [
  { id: "overview", label: "Panel", alt: "Panel de campañas, trabajos y avisos" },
  { id: "studio", label: "Estudio", alt: "Estudio de contenido con la revisión de Dal banco al forno" },
  { id: "rules", label: "Reglas", alt: "Listado de reglas editoriales del negocio" },
  { id: "chat", label: "Chat", alt: "Conversación de ejemplo con el agente del estudio" },
  { id: "analytics", label: "Analíticas", alt: "Resumen de analíticas de redes y del sitio web" },
] as const;

export function DeviceGallery() {
  return (
    <fieldset className="lp-gallery">
      <legend className="lp-visually-hidden">Vista de la aplicación de ejemplo</legend>
      <div className="lp-gallery-header">
        <div className="lp-view-options">
          {views.map(({ id, label }, index) => (
            <div key={id}>
              <input type="radio" name="lp-gallery-view" id={`lp-view-${id}`} defaultChecked={index === 0} />
              <label htmlFor={`lp-view-${id}`}>{label}</label>
            </div>
          ))}
        </div>
        <p>Ejemplo · <span translate="no">Pizzeria Fuoco Lento</span></p>
      </div>

      {views.map(({ id, alt }) => (
        <div className="lp-gallery-devices" key={id} data-view={id}>
          <div className="lp-gallery-laptop">
            <Laptop kind="graphite">
              <LaptopCapture view={id} alt={`${alt} en la versión de escritorio`} />
            </Laptop>
          </div>
          <div className="lp-gallery-phone">
            <Phone>
              <img
                src={`/landing/${id}-mobile.webp`}
                srcSet={`/landing/${id}-mobile-small.webp 195w, /landing/${id}-mobile.webp 390w`}
                sizes="(max-width: 640px) 19vw, (max-width: 1100px) 15vw, 160px"
                alt={`${alt} en la versión móvil`}
                width={390}
                height={844}
                loading="lazy"
                decoding="async"
              />
            </Phone>
          </div>
        </div>
      ))}
    </fieldset>
  );
}
