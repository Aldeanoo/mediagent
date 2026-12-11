import { ArrowRight, CheckCircle2, MessageSquareText } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export function BeforeAfterLoop() {
  return (
    <div className="grid gap-10 lg:grid-cols-12 lg:items-start">
      {/* Left: real v1 vs v2 frame comparison */}
      <div className="lg:col-span-7 space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:gap-5">
          {/* Revision 1 */}
          <figure className="overflow-hidden rounded-[var(--radius-lg)] border border-border bg-panel shadow-panel">
            <div className="flex items-center justify-between gap-2 border-b border-border bg-canvas/80 px-3 py-2.5 sm:px-4">
              <span className="font-mono text-xs font-medium text-ink">v1 · Antes</span>
              <span className="font-mono text-[11px] text-ink-subtle tabular-nums">31,5 s</span>
            </div>
            <div className="relative aspect-[3/4] w-full overflow-hidden bg-code">
              <img
                src="/demo/landing/v1-hook.webp"
                alt="Revisión v1 comenzando con manos estirando masa sobre el banco"
                className="h-full w-full object-cover object-center"
              />
              <span className="absolute left-2.5 top-2.5 rounded-[var(--radius-sm)] bg-black/70 px-2 py-0.5 font-mono text-[10px] text-white tabular-nums">
                00:00 · Clip 1
              </span>
            </div>
            <figcaption className="space-y-1 p-3 sm:p-4">
              <p className="text-xs font-medium text-ink sm:text-sm">
                Arranque lento en banco
              </p>
              <p className="text-xs leading-relaxed text-ink-muted">
                Empieza estirando masa en <span className="font-mono">32.9 s</span> del bruto, sin mostrar fuego ni horno.
              </p>
            </figcaption>
          </figure>

          {/* Revision 2 */}
          <figure className="overflow-hidden rounded-[var(--radius-lg)] border border-ok/45 bg-panel shadow-panel">
            <div className="flex items-center justify-between gap-2 border-b border-ok/25 bg-ok-soft/60 px-3 py-2.5 sm:px-4">
              <span className="font-mono text-xs font-semibold text-ok">v2 · Aprobada</span>
              <span className="font-mono text-[11px] text-ok tabular-nums">34,1 s</span>
            </div>
            <div className="relative aspect-[3/4] w-full overflow-hidden bg-code">
              <img
                src="/demo/landing/v2-hook.webp"
                alt="Revisión v2 abriendo con la pizza entrando al horno de leña encendido"
                className="h-full w-full object-cover object-center"
              />
              <span className="absolute left-2.5 top-2.5 rounded-[var(--radius-sm)] bg-ok px-2 py-0.5 font-mono text-[10px] font-medium text-white tabular-nums">
                00:00–00:02.6 · Nuevo gancho
              </span>
            </div>
            <figcaption className="space-y-1 p-3 sm:p-4">
              <p className="text-xs font-medium text-ink sm:text-sm">
                Pizza entrando al horno
              </p>
              <p className="text-xs leading-relaxed text-ink-muted">
                Inserta <span className="font-mono">2,6 s</span> de pala en el horno de leña antes de la narración en el banco.
              </p>
            </figcaption>
          </figure>
        </div>

        {/* Timeline diff bar */}
        <div className="rounded-[var(--radius-md)] border border-border bg-panel px-4 py-3 text-xs text-ink-muted flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[11px] text-ink">plan.json</span>
            <span>v1 intacta (3 clips)</span>
            <ArrowRight className="h-3.5 w-3.5 text-ink-subtle" />
            <span className="font-medium text-ok">v2 creada aparte (4 clips, +2,6 s)</span>
          </div>
          <span className="font-mono text-[11px] text-ink-subtle">
            Pizzeria Fuoco Lento · Ejemplo
          </span>
        </div>
      </div>

      {/* Right: correction -> persisted StyleRule */}
      <div className="lg:col-span-5 space-y-6">
        <div className="space-y-3">
          <h2 className="font-display text-3xl font-semibold leading-[1.12] text-ink sm:text-[2.375rem]">
            Una corrección que no vuelves a repetir.
          </h2>
          <p className="text-[15px] leading-relaxed text-ink-muted">
            Cuando pides un cambio sobre una preview, Marketing OS conserva intacta la revisión
            anterior y puede convertir tu indicación en una regla activa dentro de{" "}
            <code className="rounded-[var(--radius-sm)] bg-muted px-1.5 py-0.5 font-mono text-xs text-ink">
              preferences.json
            </code>
            .
          </p>
        </div>

        {/* Owner feedback */}
        <div className="rounded-[var(--radius-lg)] border border-border bg-panel p-4 sm:p-5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted">
              <MessageSquareText className="h-3.5 w-3.5 text-accent" />
              Corrección del dueño sobre v1
            </span>
            <span className="font-mono text-[11px] text-ink-subtle">rev_01M9HVSH…</span>
          </div>
          <blockquote className="text-sm font-medium leading-relaxed text-ink sm:text-[15px]">
            «El gancho es lento, empieza con la pizza entrando al horno.»
          </blockquote>
        </div>

        {/* Exact saved StyleRule */}
        <div className="rounded-[var(--radius-lg)] border border-[#bdd9ca] bg-ok-soft/65 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ok">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              Regla guardada y aplicada en v2
            </span>
            <Badge variant="ok">Activa · video</Badge>
          </div>

          <p className="text-sm leading-relaxed text-ink">
            En los reels de proceso de pizza, abrir con la pizza entrando al horno en los primeros
            tres segundos cuando el lote incluya ese plano.
          </p>

          <dl className="grid grid-cols-1 gap-1.5 border-t border-[#bdd9ca] pt-3 font-mono text-[11px] text-ink-muted">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-ink-subtle">id</dt>
              <dd className="truncate text-ink">rul_01M9HVV1WWDJ16CQW2SEX4CN5S</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-ink-subtle">source.kind</dt>
              <dd className="text-ink">&quot;correction&quot;</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-ink-subtle">contentId</dt>
              <dd className="truncate text-ink">cnt_01M9HVSFDJ713KNY193AW061VN</dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
}
