import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { BeforeAfterLoop } from "@/components/landing/before-after-loop";
import { EntryPointsSwitcher } from "@/components/landing/entry-points-switcher";
import { HeroReelPlayer } from "@/components/landing/hero-reel-player";
import { StudioShowcase } from "@/components/landing/studio-showcase";
import { Button } from "@/components/ui/button";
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
    <div className="min-h-dvh bg-canvas text-ink">
      {/* Minimal top navigation */}
      <header className="sticky top-0 z-30 border-b border-border bg-canvas/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link
            href="/"
            className="flex items-center gap-2.5 font-display text-lg font-semibold tracking-tight text-ink shrink-0"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] bg-accent text-sm font-semibold text-canvas">
              M
            </span>
            <span>Marketing OS</span>
          </Link>

          <nav
            aria-label="Navegación principal"
            className="hidden md:flex items-center gap-8 text-sm text-ink-muted"
          >
            <a href="#flujo" className="transition-colors hover:text-ink">
              Flujo
            </a>
            <a href="#revision" className="transition-colors hover:text-ink">
              Antes y después
            </a>
            <a href="#accesos" className="transition-colors hover:text-ink">
              Tres accesos
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <Button variant="ghost" size="sm" asChild>
              <Link href="/auth/login">Entrar</Link>
            </Button>
            <Button variant="primary" size="sm" asChild>
              <Link href="/auth/register">Empezar</Link>
            </Button>
          </div>
        </div>
      </header>

      <main>
        {/* Asymmetric Editorial Hero */}
        <section className="mx-auto max-w-6xl px-5 pb-16 pt-10 sm:px-8 sm:pb-24 sm:pt-16 lg:pt-20">
          <div className="grid gap-12 lg:grid-cols-12 lg:items-center lg:gap-10">
            <div className="space-y-6 lg:col-span-7">
              <h1 className="font-display text-[2.25rem] font-semibold leading-[1.06] tracking-[-0.025em] text-ink sm:text-[3rem] lg:text-[3.5rem]">
                De tu cocina al reel final, sin perder tu oficio.
              </h1>

              <p className="max-w-[54ch] text-base leading-[1.6] text-ink-muted sm:text-lg">
                Marketing OS convierte los vídeos que ya grabas en piezas revisadas, calendario
                editorial y web — recordando cada corrección para el siguiente montaje.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button variant="primary" size="lg" asChild>
                  <Link href="/auth/register">
                    Empezar gratis
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
                {mock ? (
                  <Button variant="outline" size="lg" asChild>
                    <Link href="/app">Explorar demo: Fuoco Lento</Link>
                  </Button>
                ) : (
                  <Button variant="outline" size="lg" asChild>
                    <Link href="/auth/login">Entrar al estudio</Link>
                  </Button>
                )}
              </div>

              <div className="border-t border-border pt-5">
                <p className="text-xs leading-relaxed text-ink-subtle">
                  Originales en solo lectura · Revisiones inmutables · Núcleo compartido entre
                  MCP, Web App y Deska. Ejemplo mostrado:{" "}
                  <span className="font-medium text-ink-muted">Pizzeria Fuoco Lento</span>{" "}
                  (negocio ficticio).
                </p>
              </div>
            </div>

            <div className="lg:col-span-5">
              <HeroReelPlayer />
            </div>
          </div>
        </section>

        {/* Product Showcase + Real Pipeline */}
        <section id="flujo" className="border-y border-border bg-muted/40 py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="mb-10 max-w-2xl space-y-3">
              <h2 className="font-display text-[1.75rem] font-semibold leading-[1.12] text-ink sm:text-[2.375rem]">
                El flujo completo en una sola pieza.
              </h2>
              <p className="text-[15px] leading-relaxed text-ink-muted sm:text-base">
                Cada etapa produce archivos, guiones visuales y comprobaciones con el mismo
                identificador en tu disco, en la web y en Deska.
              </p>
            </div>

            <StudioShowcase />

            {/* 5-step hairline pipeline ledger */}
            <ol className="mt-10 grid gap-6 border-t border-border pt-8 sm:grid-cols-2 lg:grid-cols-5 lg:gap-5">
              {PIPELINE_STAGES.map((stage) => (
                <li key={stage.step} className="space-y-1.5">
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-xs text-accent tabular-nums">
                      {stage.step}
                    </span>
                    <h3 className="font-display text-base font-semibold text-ink">
                      {stage.name}
                    </h3>
                  </div>
                  <p className="text-xs leading-relaxed text-ink-muted sm:text-[13px]">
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
        <section id="accesos" className="border-y border-border bg-panel py-16 sm:py-24">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="mb-10 max-w-2xl space-y-3">
              <h2 className="font-display text-[1.75rem] font-semibold leading-[1.12] text-ink sm:text-[2.375rem]">
                Un mismo núcleo. Tres formas de entrar.
              </h2>
              <p className="text-[15px] leading-relaxed text-ink-muted sm:text-base">
                Usa tu propio agente en local si eres técnico, aprueba desde el navegador si llevas
                el negocio o revisa junto a tu agente en Deska.
              </p>
            </div>

            <EntryPointsSwitcher />
          </div>
        </section>

        {/* Concrete Engineering Guarantees */}
        <section className="bg-muted/45 py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="mb-8 max-w-xl">
              <h2 className="font-display text-2xl font-semibold leading-tight text-ink sm:text-3xl">
                Garantías de diseño, sin letra pequeña.
              </h2>
            </div>

            <dl className="grid gap-8 border-t border-border pt-8 sm:grid-cols-2 lg:grid-cols-4">
              {GUARANTEES.map((item) => (
                <div key={item.title} className="space-y-2">
                  <dt className="space-y-1">
                    <span className="block font-mono text-[11px] text-ink-subtle">
                      {item.label}
                    </span>
                    <span className="block font-display text-lg font-semibold leading-snug text-ink">
                      {item.title}
                    </span>
                  </dt>
                  <dd className="text-sm leading-relaxed text-ink-muted">{item.detail}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* Quiet Closing CTA */}
        <section className="border-t border-border bg-canvas py-16 sm:py-20">
          <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 sm:px-8 md:flex-row md:items-end md:justify-between">
            <div className="max-w-xl space-y-2.5">
              <h2 className="font-display text-2xl font-semibold leading-tight text-ink sm:text-3xl">
                Empieza con el material que ya tienes grabado.
              </h2>
              <p className="text-sm leading-relaxed text-ink-muted sm:text-[15px]">
                Configura tu negocio en pocos minutos y vincula tu carpeta local cuando quieras
                renderizar el máster.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Button variant="primary" size="lg" asChild>
                <Link href="/auth/register">Crear cuenta</Link>
              </Button>
              <Button variant="outline" size="lg" asChild>
                <Link href={mock ? "/app" : "/auth/login"}>
                  {mock ? "Abrir demo" : "Entrar"}
                </Link>
              </Button>
            </div>
          </div>
        </section>
      </main>

      {/* Sober Footer */}
      <footer className="border-t border-border bg-canvas py-8">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 text-xs text-ink-subtle sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium text-ink">Marketing OS</span>
            <span aria-hidden="true">·</span>
            <span>Ejemplo mostrado: Pizzeria Fuoco Lento (negocio ficticio)</span>
          </div>

          <div className="flex items-center gap-6 text-ink-muted">
            <a href="#accesos" className="transition-colors hover:text-ink">
              MCP y CLI
            </a>
            <Link href="/auth/login" className="transition-colors hover:text-ink">
              Entrar
            </Link>
            <Link href="/auth/register" className="transition-colors hover:text-ink">
              Empezar
            </Link>
            {mock ? (
              <Link
                href="/app"
                className="font-medium text-accent transition-colors hover:text-accent-hover"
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
