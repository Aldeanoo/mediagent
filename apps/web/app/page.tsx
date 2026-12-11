import Link from "next/link";
import {
  CheckCircle2,
  FolderGit2,
  GitBranch,
  Layers,
  MonitorSmartphone,
  PanelRight,
  Repeat,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { isMockMode } from "@/lib/env";

const WORKFLOW_STEPS = [
  {
    name: "Inventario",
    detail: "Indexamos tus vídeos y fotos sin tocar nunca los archivos originales.",
  },
  {
    name: "Propuestas",
    detail: "El agente agrupa tomas, guiones y copias según tus objetivos y tu idioma.",
  },
  {
    name: "Preview 720p",
    detail: "Ves un adelanto ligero en minutos, con color corregido y subtítulos.",
  },
  {
    name: "Correcciones",
    detail: "Pides cambios en español natural sobre la revisión exacta, sin perder versiones.",
  },
  {
    name: "Aprobación",
    detail: "Fijas la revisión ganadora con control de calidad verificado.",
  },
  {
    name: "Final",
    detail: "El motor renderiza el máster desde tus grabaciones originales hasta 4K.",
  },
  {
    name: "Calendario",
    detail: "Cada pieza queda ubicada por canal, formato y fecha de salida.",
  },
  {
    name: "Métricas",
    detail: "Informes trazables por fuente y fecha para decidir la siguiente semana.",
  },
];

const THREE_ENTRY_POINTS = [
  {
    icon: FolderGit2,
    title: "Tu repositorio con tu propio agente",
    subtitle: "Claude Code, Codex o cualquier cliente MCP + CLI",
    description:
      "Trabajas directamente sobre tu carpeta local de negocio. El agente llama a las herramientas del núcleo, nunca toca los originales y sincroniza cambios cuando quieras.",
  },
  {
    icon: MonitorSmartphone,
    title: "Esta Web App en móvil o escritorio",
    subtitle: "Pensada para dueños sin perfil técnico",
    description:
      "Revisa previews desde la barra del local, aprueba o pide cambios con un botón, consulta reglas activas y habla con el agente desde cualquier navegador.",
  },
  {
    icon: PanelRight,
    title: "Community Panel en Deska",
    subtitle: "Revisión rápida sin salir de tu mesa de trabajo",
    description:
      "Previsualiza las piezas junto a tu agente en el escritorio. Las decisiones que tomas en el panel se ejecutan con los mismos IDs y el mismo historial.",
  },
];

export default function LandingPage() {
  const mock = isMockMode();

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      {/* Top navigation */}
      <header className="sticky top-0 z-30 border-b border-border bg-canvas/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link
            href="/"
            className="flex items-center gap-2.5 font-display text-lg font-semibold text-ink"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-sm font-bold text-white">
              M
            </span>
            <span>Marketing OS</span>
          </Link>

          <nav aria-label="Secciones" className="hidden md:flex items-center gap-7 text-sm text-ink-muted">
            <a href="#problema" className="hover:text-ink transition-colors">
              El problema
            </a>
            <a href="#entradas" className="hover:text-ink transition-colors">
              Tres formas de entrar
            </a>
            <a href="#flujo" className="hover:text-ink transition-colors">
              Cómo funciona
            </a>
            <a href="#aprendizaje" className="hover:text-ink transition-colors">
              Reglas del negocio
            </a>
            <a href="#repo" className="hover:text-ink transition-colors">
              Repositorio
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" asChild>
              <Link href="/auth/login">Entrar</Link>
            </Button>
            <Button variant="primary" size="sm" asChild>
              <Link href="/auth/register">Registrarse</Link>
            </Button>
          </div>
        </div>
      </header>

      <main>
        {/* Editorial Hero */}
        <section className="mx-auto max-w-6xl px-4 pb-16 pt-12 sm:px-6 sm:pt-16 lg:px-8 lg:pb-24 lg:pt-20">
          <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="neutral">Núcleo compartido para Web, MCP y Deska</Badge>
                {mock ? <Badge variant="accent">Demo interactiva disponible</Badge> : null}
              </div>

              <h1 className="font-display text-4xl font-semibold leading-[1.08] tracking-tight text-ink sm:text-5xl lg:text-[3.5rem]">
                Tu material real de cocina o taller, convertido en campañas listas para publicar.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-ink-muted sm:text-lg">
                Marketing OS es un estudio de marketing guiado por agentes para pequeños negocios.
                Toma los vídeos y fotos que ya grabas en el día a día y los transforma en reels
                revisados, fotografías cuidadas, calendario editorial, sitio web e informes,
                recordando siempre cómo hablas y cómo editas.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Button variant="primary" size="md" asChild>
                  <Link href="/auth/register">Crear cuenta gratis</Link>
                </Button>
                <Button variant="outline" size="md" asChild>
                  <Link href="/auth/login">Entrar a mi estudio</Link>
                </Button>
                {mock ? (
                  <Button variant="secondary" size="md" asChild>
                    <Link href="/app">Ver demo: Fuoco Lento</Link>
                  </Button>
                ) : null}
              </div>

              <p className="text-xs text-ink-subtle max-w-lg leading-relaxed">
                Tus archivos originales permanecen intactos en solo lectura. Cada versión, regla y
                trabajo conserva el mismo identificador tanto en tu repositorio local como en la web.
              </p>
            </div>

            {/* Real photographic composition — Pizzeria Fuoco Lento example */}
            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-border bg-panel p-4 shadow-xs">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-border">
                  <div className="min-w-0">
                    <p className="font-display text-sm font-semibold text-ink truncate">
                      Pizzeria Fuoco Lento
                    </p>
                    <p className="text-xs text-ink-muted">
                      Revisión v2 · Subtítulos en italiano
                    </p>
                  </div>
                  <Badge variant="warn">Ejemplo</Badge>
                </div>

                <div className="mt-3 grid grid-cols-12 gap-3">
                  <figure className="col-span-7 overflow-hidden rounded-xl border border-border bg-muted">
                    <img
                      src="/demo/oven-pull.jpg"
                      alt="Pizzaiolo sacando una pizza napolitana del horno de leña"
                      className="aspect-[9/13] w-full object-cover"
                    />
                  </figure>
                  <div className="col-span-5 flex flex-col gap-3">
                    <figure className="overflow-hidden rounded-xl border border-border bg-muted">
                      <img
                        src="/demo/dough-hands.jpg"
                        alt="Manos estirando masa madre de 72 horas sobre mesa de madera"
                        className="aspect-[4/5] w-full object-cover"
                      />
                    </figure>
                    <figure className="overflow-hidden rounded-xl border border-border bg-muted">
                      <img
                        src="/demo/basil-burrata.jpg"
                        alt="Pizza Margherita recién salida con hojas de albahaca fresca"
                        className="aspect-[4/3] w-full object-cover"
                      />
                    </figure>
                  </div>
                </div>

                <div className="mt-3 rounded-xl bg-muted/70 px-3.5 py-2.5 text-xs text-ink-muted flex items-start gap-2.5">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-ok mt-0.5" />
                  <span>
                    <strong className="font-medium text-ink">Control de calidad superado:</strong>{" "}
                    tono cálido natural preservado y subtítulos karaoke colocados en el tercio inferior.
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* The Problem */}
        <section id="problema" className="border-y border-border bg-muted/45 py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="grid gap-10 lg:grid-cols-12 lg:items-start">
              <div className="lg:col-span-5 space-y-3">
                <h2 className="font-display text-3xl font-semibold text-ink sm:text-4xl">
                  El contenido de un negocio se rompe entre cinco herramientas distintas.
                </h2>
                <p className="text-base leading-relaxed text-ink-muted">
                  Grabas en el teléfono durante el servicio, subes clips sin nombre a una nube,
                  alguien edita en otro programa, las correcciones quedan enterradas en mensajes de
                  chat y el calendario vive en una hoja aparte.
                </p>
              </div>

              <div className="lg:col-span-7 grid gap-4 sm:grid-cols-2">
                <article className="rounded-xl border border-border bg-panel p-5 space-y-2">
                  <h3 className="font-display text-lg font-semibold text-ink">
                    El contexto se pierde en cada paso
                  </h3>
                  <p className="text-sm leading-relaxed text-ink-muted">
                    Cada semana toca volver a explicar quién debe salir en cámara, dónde poner los
                    subtítulos, qué palabras evitar o qué idioma hablan tus clientes.
                  </p>
                </article>

                <article className="rounded-xl border border-border bg-panel p-5 space-y-2">
                  <h3 className="font-display text-lg font-semibold text-ink">
                    Revisiones desordenadas y copias pisadas
                  </h3>
                  <p className="text-sm leading-relaxed text-ink-muted">
                    Archivos llamados <span className="font-mono text-xs">reel_final_v3_bueno.mp4</span>{" "}
                    sin rastro de qué cambió ni de si el vídeo final se exportó desde el original en 4K.
                  </p>
                </article>

                <article className="rounded-xl border border-border bg-panel p-5 space-y-2">
                  <h3 className="font-display text-lg font-semibold text-ink">
                    Cero conexión entre oficio y publicación
                  </h3>
                  <p className="text-sm leading-relaxed text-ink-muted">
                    El calendario no sabe qué pieza ya está aprobada y el material bueno se queda
                    olvidado en un disco externo sin llegar a redes ni a la web.
                  </p>
                </article>

                <article className="rounded-xl border border-border bg-panel p-5 space-y-2">
                  <h3 className="font-display text-lg font-semibold text-ink">
                    Un solo núcleo que lo mantiene todo unido
                  </h3>
                  <p className="text-sm leading-relaxed text-ink-muted">
                    Marketing OS guarda perfil, inventario, revisiones inmutables, reglas y calendario
                    con contratos claros, accesibles desde el lugar que prefieras.
                  </p>
                </article>
              </div>
            </div>
          </div>
        </section>

        {/* Three Ways In */}
        <section id="entradas" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
          <div className="max-w-2xl space-y-3">
            <h2 className="font-display text-3xl font-semibold text-ink sm:text-4xl">
              Tres formas de trabajar sobre el mismo negocio.
            </h2>
            <p className="text-base leading-relaxed text-ink-muted">
              Si eres técnico puedes usar tu propio agente en local; si llevas la cocina o la tienda
              puedes aprobar desde el móvil. Todos ven exactamente los mismos IDs, revisiones y reglas.
            </p>
          </div>

          <div className="mt-10 grid gap-6 md:grid-cols-3">
            {THREE_ENTRY_POINTS.map((entry) => {
              const Icon = entry.icon;
              return (
                <article
                  key={entry.title}
                  className="flex flex-col justify-between rounded-xl border border-border bg-panel p-6 space-y-4"
                >
                  <div className="space-y-3">
                    <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-muted text-accent">
                      <Icon className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="font-display text-xl font-semibold text-ink">
                        {entry.title}
                      </h3>
                      <p className="mt-1 text-xs font-medium text-ink-subtle">
                        {entry.subtitle}
                      </p>
                    </div>
                    <p className="text-sm leading-relaxed text-ink-muted">
                      {entry.description}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* How it works — genuine sequential pipeline */}
        <section id="flujo" className="border-y border-border bg-panel py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl space-y-3">
              <h2 className="font-display text-3xl font-semibold text-ink sm:text-4xl">
                De una carpeta de grabaciones a piezas publicadas, paso a paso.
              </h2>
              <p className="text-base leading-relaxed text-ink-muted">
                Cada etapa produce archivos y estados verificables: nada se publica a ciegas y nunca
                sobrescribimos una versión anterior.
              </p>
            </div>

            <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {WORKFLOW_STEPS.map((step, index) => (
                <li
                  key={step.name}
                  className="rounded-xl border border-border bg-canvas p-5 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-display text-base font-semibold text-ink">
                      {step.name}
                    </span>
                    <span className="font-mono text-xs text-ink-subtle">
                      Paso {index + 1}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed text-ink-muted">{step.detail}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Learning loop */}
        <section id="aprendizaje" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
          <div className="grid gap-10 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-6 space-y-5">
              <div className="inline-flex items-center gap-2 rounded-full border border-border bg-panel px-3 py-1 text-xs font-medium text-ink-muted">
                <Repeat className="h-3.5 w-3.5 text-accent" />
                Memoria editorial persistente
              </div>

              <h2 className="font-display text-3xl font-semibold text-ink sm:text-4xl">
                Cada corrección se convierte en una regla del negocio.
              </h2>

              <p className="text-base leading-relaxed text-ink-muted">
                Cuando pides un cambio sobre una preview —por ejemplo, bajar los subtítulos para no
                tapar la pala del horno— Marketing OS puede guardar esa indicación como regla activa.
                La revisión siguiente y todos los reels futuros nacen ya corregidos y pasan control de
                calidad frente a tus reglas.
              </p>

              <div className="space-y-3 pt-1">
                <div className="rounded-xl border border-border bg-panel p-4">
                  <p className="text-xs font-medium text-ink-subtle">
                    Corrección del dueño en revisión v1
                  </p>
                  <p className="mt-1 text-sm text-ink">
                    «Los subtítulos en el centro tapan la pala cuando saco la pizza. Ponlos siempre
                    abajo del todo con la palabra activa en rojo.»
                  </p>
                </div>

                <div className="rounded-xl border border-[#bdd9ca] bg-ok-soft/65 p-4 flex items-start gap-3">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-ok mt-0.5" />
                  <div>
                    <p className="text-xs font-medium text-ok">
                      Regla guardada y aplicada automáticamente desde v2
                    </p>
                    <p className="mt-1 text-sm text-ink">
                      Subtítulos karaoke en italiano siempre en el tercio inferior, palabra activa{" "}
                      <span className="font-mono text-xs">#B83823</span>.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="overflow-hidden rounded-2xl border border-border bg-panel">
                <img
                  src="/demo/prep-counter.jpg"
                  alt="Barra de preparación de una pizzería artesanal con ingredientes frescos"
                  className="aspect-[16/10] w-full object-cover"
                />
                <div className="p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="font-display text-base font-semibold text-ink">
                      Reglas visibles, activables y auditables
                    </p>
                    <p className="mt-1 text-sm text-ink-muted">
                      Consulta el origen de cada regla (onboarding, corrección o manual) y actívala o
                      desactívala cuando cambie tu temporada.
                    </p>
                  </div>
                  <Badge variant="warn">Ejemplo · Fuoco Lento</Badge>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Repo anchor + CTA */}
        <section id="repo" className="border-t border-border bg-muted/55 py-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="rounded-2xl border border-border bg-panel p-6 sm:p-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-8">
              <div className="max-w-2xl space-y-3">
                <div className="inline-flex items-center gap-2 text-sm font-medium text-ink-muted">
                  <GitBranch className="h-4 w-4 text-accent" />
                  Código abierto y flujo local-first
                </div>
                <h2 className="font-display text-2xl font-semibold text-ink sm:text-3xl">
                  Empieza desde la web o vincula tu repositorio local en un minuto.
                </h2>
                <p className="text-sm sm:text-base leading-relaxed text-ink-muted">
                  Crea tu negocio con el asistente guiado, o enlaza tu estación local con{" "}
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-ink">
                    marketing-os link --code XXXXXXXX
                  </code>{" "}
                  para renderizar desde tus archivos originales sin subir gigabytes innecesarios.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <Button variant="primary" size="lg" asChild>
                  <Link href="/auth/register">Registrarse</Link>
                </Button>
                <Button variant="outline" size="lg" asChild>
                  <Link href="/auth/login">Entrar</Link>
                </Button>
                <Button variant="secondary" size="lg" asChild>
                  <a href="#repo">
                    <Layers className="h-4 w-4" />
                    Ver repositorio
                  </a>
                </Button>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border bg-canvas py-8">
        <div className="mx-auto flex max-w-6xl flex-col sm:flex-row items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 text-xs text-ink-muted">
          <span>Marketing OS · Estudio de contenido guiado por agentes</span>
          <div className="flex items-center gap-5">
            <a href="#repo" className="hover:text-ink">
              Repositorio
            </a>
            <Link href="/auth/login" className="hover:text-ink">
              Entrar
            </Link>
            <Link href="/auth/register" className="hover:text-ink">
              Registrarse
            </Link>
            {mock ? (
              <Link href="/app" className="font-medium text-accent hover:text-accent-hover">
                Abrir demo
              </Link>
            ) : null}
          </div>
        </div>
      </footer>
    </div>
  );
}
