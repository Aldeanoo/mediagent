import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { BeforeAfterLoop } from "@/components/landing/before-after-loop";
import { EntryPointsSwitcher } from "@/components/landing/entry-points-switcher";
import { HeroReelPlayer } from "@/components/landing/hero-reel-player";
import { StudioShowcase } from "@/components/landing/studio-showcase";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { isMockMode } from "@/lib/env";

const PIPELINE_STAGES = [
  {
    step: "01",
    name: "Material",
    detail: "Indexa tus vídeos 4K HLG y fotos sin copiar ni modificar los originales.",
  },
  {
    step: "02",
    name: "Preview 720p",
    detail: "Genera un adelanto ligero con color BT.709, guion visual y karaoke.",
  },
  {
    step: "03",
    name: "Corrección",
    detail: "Pides cambios en español natural sobre la revisión exacta.",
  },
  {
    step: "04",
    name: "Regla aprendida",
    detail: "Tu criterio se guarda en preferences.json y guía el siguiente montaje.",
  },
  {
    step: "05",
    name: "Final desde 4K",
    detail: "Al aprobar, el motor compila el máster directamente desde los originales.",
  },
];

const GUARANTEES = [
  {
    label: "Solo lectura",
    title: "Originales intactos",
    detail:
      "Las carpetas grabadas nunca se alteran. Proxies, previews y renders viven aparte en workspaces/<slug>/.",
  },
  {
    label: "Historial limpio",
    title: "Revisiones inmutables",
    detail:
      "Cada cambio crea una nueva revisión numerada con su plan.json, storyboard y QA; ninguna versión pisa a otra.",
  },
  {
    label: "Calidad de máster",
    title: "Render final desde 4K",
    detail:
      "Revisas en 720p en minutos; al aprobar, el worker local exporta desde los archivos originales con mapeo HLG a BT.709.",
  },
  {
    label: "Arquitectura abierta",
    title: "Local-first y tipado",
    detail:
      "Contratos Zod compartidos (@mos/schemas) e IDs estables entre tu disco, la Web App y el panel de Deska.",
  },
];

export default function LandingPage() {
  const mock = isMockMode();

  return (
    <div className="theme-editorial min-h-dvh bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Saltar al contenido principal
      </a>

      {/* Minimal top navigation */}
      <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link
            href="/"
            translate="no"
            className="flex shrink-0 items-center gap-2.5 font-serif text-lg font-semibold tracking-tight text-foreground"
          >
            <span className="flex size-7 items-center justify-center rounded-sm bg-primary text-sm font-semibold text-primary-foreground">
              M
            </span>
            <span>Marketing OS</span>
          </Link>

          <nav
            aria-label="Navegación principal"
            className="hidden items-center gap-8 text-sm text-muted-foreground md:flex"
          >
            <a
              href="#flujo"
              className="transition-colors duration-150 ease-[var(--ease-out)] hover:text-foreground"
            >
              Flujo
            </a>
            <a
              href="#revision"
              className="transition-colors duration-150 ease-[var(--ease-out)] hover:text-foreground"
            >
              Antes y después
            </a>
            <a
              href="#accesos"
              className="transition-colors duration-150 ease-[var(--ease-out)] hover:text-foreground"
            >
              Tres accesos
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <Button variant="ghost" size="sm" asChild>
              <Link href="/auth/login">Entrar</Link>
            </Button>
            <Button size="sm" asChild>
              <Link href="/auth/register">Empezar</Link>
            </Button>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="outline-none">
        {/* Asymmetric Editorial Hero */}
        <section className="mx-auto max-w-6xl px-5 pb-16 pt-10 sm:px-8 sm:pb-24 sm:pt-16 lg:pt-20">
          <div className="grid gap-12 lg:grid-cols-12 lg:items-center lg:gap-10">
            <div className="animate-hero-enter flex flex-col gap-6 lg:col-span-7">
              <h1 className="type-hero text-foreground">
                De tu cocina al reel final, sin perder tu oficio.
              </h1>

              <p className="type-lead max-w-[56ch] text-muted-foreground">
                <span translate="no">Marketing&nbsp;OS</span> convierte los vídeos que ya grabas en
                piezas revisadas, calendario editorial y web — recordando cada corrección para el
                siguiente montaje.
              </p>

              <div className="flex flex-col gap-2.5 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
                <Button size="lg" className="w-full sm:w-auto" asChild>
                  <Link href="/auth/register">
                    Crear cuenta gratis
                    <ArrowRight data-icon="inline-end" aria-hidden="true" />
                  </Link>
                </Button>
                {mock ? (
                  <Button variant="outline" size="lg" className="w-full sm:w-auto" asChild>
                    <Link href="/app">Explorar demo: Fuoco Lento</Link>
                  </Button>
                ) : (
                  <Button variant="outline" size="lg" className="w-full sm:w-auto" asChild>
                    <Link href="/auth/login">Entrar al estudio</Link>
                  </Button>
                )}
              </div>

              <div className="flex flex-col gap-4 pt-2">
                <Separator />
                <p className="text-[13px] leading-relaxed text-muted-foreground">
                  Originales en solo lectura · Revisiones inmutables · Núcleo compartido entre{" "}
                  <span translate="no">MCP</span>, Web App y <span translate="no">Deska</span>.
                  Ejemplo mostrado:{" "}
                  <span translate="no" className="font-medium text-foreground">
                    Pizzeria Fuoco Lento
                  </span>{" "}
                  (negocio ficticio).
                </p>
              </div>
            </div>

            <div className="animate-hero-enter-delayed lg:col-span-5">
              <HeroReelPlayer />
            </div>
          </div>
        </section>

        {/* Product Showcase + Real Pipeline */}
        <section id="flujo" className="border-y border-border bg-muted/45 py-16 sm:py-24">
          <div className="mx-auto flex max-w-6xl flex-col gap-10 px-5 sm:px-8">
            <div className="flex max-w-2xl flex-col gap-3">
              <h2 className="type-display text-foreground">
                El flujo completo en una sola pieza.
              </h2>
              <p className="type-lead text-muted-foreground">
                Cada etapa produce archivos, guiones visuales y comprobaciones con el mismo
                identificador en tu disco, en la web y en <span translate="no">Deska</span>.
              </p>
            </div>

            <StudioShowcase />

            {/* 5-step hairline pipeline ledger */}
            <ol className="grid gap-6 border-t border-border pt-8 sm:grid-cols-2 lg:grid-cols-5 lg:gap-5">
              {PIPELINE_STAGES.map((stage) => (
                <li key={stage.step} className="flex flex-col gap-1.5">
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-xs font-medium text-primary tabular-nums">
                      {stage.step}
                    </span>
                    <h3 className="font-sans text-base font-semibold text-foreground">
                      {stage.name}
                    </h3>
                  </div>
                  <p className="text-[13px] leading-relaxed text-muted-foreground">
                    {stage.detail}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Real Before / After + Learned Rule */}
        <section id="revision" className="mx-auto max-w-6xl px-5 py-16 sm:px-8 sm:py-24">
          <BeforeAfterLoop />
        </section>

        {/* Three Entry Points + Real Code Block */}
        <section id="accesos" className="border-y border-border bg-card py-16 sm:py-24">
          <div className="mx-auto flex max-w-6xl flex-col gap-10 px-5 sm:px-8">
            <div className="flex max-w-2xl flex-col gap-3">
              <h2 className="type-display text-foreground">
                Un mismo núcleo. Tres formas de entrar.
              </h2>
              <p className="type-lead text-muted-foreground">
                Usa tu propio agente en local si eres técnico, aprueba desde el navegador si llevas
                el negocio o revisa junto a tu agente en <span translate="no">Deska</span>.
              </p>
            </div>

            <EntryPointsSwitcher />
          </div>
        </section>

        {/* Concrete Engineering Guarantees */}
        <section className="bg-muted/45 py-16 sm:py-20">
          <div className="mx-auto flex max-w-6xl flex-col gap-8 px-5 sm:px-8">
            <div className="max-w-xl">
              <h2 className="type-section-title text-foreground">
                Garantías de diseño, sin letra pequeña.
              </h2>
            </div>

            <dl className="grid gap-8 border-t border-border pt-8 sm:grid-cols-2 lg:grid-cols-4">
              {GUARANTEES.map((item) => (
                <div key={item.title} className="flex flex-col gap-2">
                  <dt className="flex flex-col gap-1">
                    <span className="font-mono text-xs text-muted-foreground">
                      {item.label}
                    </span>
                    <span className="font-sans text-base font-semibold leading-snug text-foreground">
                      {item.title}
                    </span>
                  </dt>
                  <dd className="text-sm leading-relaxed text-muted-foreground">{item.detail}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* Quiet Closing CTA */}
        <section className="border-t border-border bg-background py-16 sm:py-20">
          <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 sm:px-8 md:flex-row md:items-end md:justify-between">
            <div className="flex max-w-xl flex-col gap-2.5">
              <h2 className="type-section-title text-foreground">
                Empieza con el material que ya tienes grabado.
              </h2>
              <p className="text-sm leading-relaxed text-muted-foreground sm:text-base">
                Configura tu negocio en pocos minutos y vincula tu carpeta local cuando quieras
                renderizar el máster.
              </p>
            </div>

            <div className="flex w-full shrink-0 flex-col gap-2.5 sm:w-auto sm:flex-row sm:items-center sm:gap-3">
              <Button size="lg" className="w-full sm:w-auto" asChild>
                <Link href="/auth/register">Crear cuenta</Link>
              </Button>
              <Button variant="outline" size="lg" className="w-full sm:w-auto" asChild>
                <Link href={mock ? "/app" : "/auth/login"}>
                  {mock ? "Abrir demo" : "Entrar"}
                </Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      {/* Sober Footer */}
      <footer className="border-t border-border bg-background py-8">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span translate="no" className="font-medium text-foreground">
              Marketing OS
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Ejemplo mostrado: <span translate="no">Pizzeria Fuoco Lento</span> (negocio ficticio)
            </span>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-5">
            <a
              href="#accesos"
              className="inline-flex min-h-6 items-center whitespace-nowrap transition-colors duration-150 ease-[var(--ease-out)] hover:text-foreground"
            >
              MCP y CLI
            </a>
            <Link
              href="/auth/login"
              className="inline-flex min-h-6 items-center whitespace-nowrap transition-colors duration-150 ease-[var(--ease-out)] hover:text-foreground"
            >
              Entrar
            </Link>
            <Link
              href="/auth/register"
              className="inline-flex min-h-6 items-center whitespace-nowrap transition-colors duration-150 ease-[var(--ease-out)] hover:text-foreground"
            >
              Empezar
            </Link>
            {mock ? (
              <Link
                href="/app"
                className="inline-flex min-h-6 items-center whitespace-nowrap font-medium text-primary transition-colors duration-150 ease-[var(--ease-out)] hover:text-primary-hover"
              >
                Abrir demo
              </Link>
            ) : null}
          </div>
        </div>
      </footer>
    </div>
  );
}
