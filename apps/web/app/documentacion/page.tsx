import { publicMetadata } from "@/components/landing/public-metadata";
import Link from "next/link";
import { repository, SiteFooter, SiteHeader } from "@/components/landing/site-chrome";
import "@/components/landing/landing.css";

export const metadata = publicMetadata("/documentacion", "Documentación | Marketing OS", "Cómo preparar, revisar y exportar un reel con Marketing OS.");

export default function Page() {
  return (
    <div className="lp-root">
      <SiteHeader />
      <main id="main-content" className="lp-wrap lp-legal" tabIndex={-1}>
        <h1>Documentación</h1>
        <p className="lp-legal-lead">Cómo preparar tu primer montaje con material del negocio.</p>
        <section>
          <h2>Prepara el lote</h2>
          <p>Configura el idioma y las reglas de tu negocio. Elige la carpeta de los vídeos y fotos que quieres usar. El equipo local lee los originales y guarda por separado las vistas previas y exportaciones.</p>
        </section>
        <section>
          <h2>Revisa y corrige</h2>
          <p>Abre el montaje en el estudio. Pide los cambios sobre la revisión que estás viendo y guarda como regla las indicaciones que se repitan.</p>
        </section>
        <section>
          <h2>Aprueba y exporta</h2>
          <p>Cuando el montaje esté listo, aprueba la revisión para preparar el máster. Puedes ver el proceso con <Link href="/para/pizzerias" prefetch={false}>el ejemplo de Fuoco Lento</Link>.</p>
        </section>
        <section>
          <h2>Trabaja desde el repositorio</h2>
          <p>El repositorio contiene el código y las instrucciones de configuración del agente local, la CLI y el servidor MCP. <a href={repository}>Ver en GitHub</a>.</p>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
