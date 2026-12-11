import { ArrowRight, CheckCircle2, MessageSquareText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

export function BeforeAfterLoop() {
  return (
    <div className="grid min-w-0 gap-10 lg:grid-cols-12 lg:items-start">
      {/* Left: real v1 vs v2 frame comparison */}
      <div className="flex min-w-0 flex-col gap-4 lg:col-span-7">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {/* Revision 1 */}
          <Card className="gap-0 overflow-hidden py-0">
            <div className="flex items-center justify-between gap-2 border-b border-border bg-background/80 px-4 py-2.5">
              <span className="font-mono text-xs font-medium text-foreground">v1 · Antes</span>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                31,5&nbsp;s
              </span>
            </div>
            <div className="relative aspect-[3/4] w-full overflow-hidden bg-code">
              <img
                src="/demo/landing/v1-hook.webp"
                alt="Revisión v1 comenzando con manos estirando masa sobre el banco"
                width={540}
                height={720}
                className="size-full object-cover object-center"
              />
              <span className="absolute left-3 top-3 rounded-sm bg-black/75 px-2 py-0.5 font-mono text-xs text-primary-foreground tabular-nums">
                00:00 · Clip 1
              </span>
            </div>
            <div className="flex flex-col gap-1 p-4">
              <p className="text-sm font-semibold text-foreground">
                Arranque lento en banco
              </p>
              <p className="text-[13px] leading-relaxed text-muted-foreground">
                Empieza estirando masa en el segundo{" "}
                <span className="font-medium text-foreground tabular-nums">32,9</span> del bruto,
                sin mostrar fuego ni horno.
              </p>
            </div>
          </Card>

          {/* Revision 2 */}
          <Card className="gap-0 overflow-hidden border-success/40 py-0">
            <div className="flex items-center justify-between gap-2 border-b border-success/25 bg-success-soft/75 px-4 py-2.5">
              <span className="font-mono text-xs font-semibold text-success">v2 · Aprobada</span>
              <span className="font-mono text-xs font-medium text-success tabular-nums">
                34,1&nbsp;s
              </span>
            </div>
            <div className="relative aspect-[3/4] w-full overflow-hidden bg-code">
              <img
                src="/demo/landing/v2-hook.webp"
                alt="Revisión v2 abriendo con la pizza entrando al horno de leña encendido"
                width={540}
                height={720}
                className="size-full object-cover object-center"
              />
              <span className="absolute left-3 top-3 rounded-sm bg-success px-2 py-0.5 font-mono text-xs font-medium text-success-foreground tabular-nums">
                00:00–00:02.6 · Nuevo gancho
              </span>
            </div>
            <div className="flex flex-col gap-1 p-4">
              <p className="text-sm font-semibold text-foreground">
                Pizza entrando al horno
              </p>
              <p className="text-[13px] leading-relaxed text-muted-foreground">
                Inserta{" "}
                <span className="font-medium text-foreground tabular-nums">2,6&nbsp;s</span> de pala
                en el horno de leña antes de la narración en el banco.
              </p>
            </div>
          </Card>
        </div>

        {/* Timeline diff bar */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-lg border border-border bg-card px-4 py-3 text-[13px] text-muted-foreground">
          <div className="flex flex-wrap items-center gap-2">
            <code translate="no" className="font-mono text-xs font-medium text-foreground">
              plan.json
            </code>
            <span>v1 intacta (3 clips)</span>
            <ArrowRight aria-hidden="true" className="size-3.5 text-muted-foreground" />
            <span className="font-medium text-success tabular-nums">
              v2 aparte (4 clips, +2,6&nbsp;s)
            </span>
          </div>
          <span translate="no" className="font-mono text-xs text-muted-foreground">
            Fuoco Lento · Ejemplo
          </span>
        </div>
      </div>

      {/* Right: correction -> persisted StyleRule */}
      <div className="flex min-w-0 flex-col gap-5 lg:col-span-5">
        <div className="flex flex-col gap-3">
          <h2 className="type-display text-foreground">
            Una corrección que no vuelves a repetir.
          </h2>
          <p className="type-lead text-muted-foreground">
            Cuando pides un cambio sobre una preview,{" "}
            <span translate="no">Marketing&nbsp;OS</span> conserva intacta la revisión anterior y
            puede convertir tu indicación en una regla activa dentro de{" "}
            <code
              translate="no"
              className="rounded-sm bg-muted px-1.5 py-0.5 font-mono text-[13px] text-foreground"
            >
              preferences.json
            </code>
            .
          </p>
        </div>

        {/* Owner feedback card */}
        <Card className="gap-3 py-5">
          <CardHeader className="flex flex-row items-center justify-between gap-2 py-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <MessageSquareText aria-hidden="true" className="size-3.5 text-primary" />
              Corrección del dueño sobre v1
            </span>
            <span translate="no" className="font-mono text-xs text-muted-foreground tabular-nums">
              rev_01M9HVSH…
            </span>
          </CardHeader>
          <CardContent className="py-0">
            <blockquote className="text-base font-medium leading-relaxed text-foreground">
              «El gancho es lento, empieza con la pizza entrando al horno.»
            </blockquote>
          </CardContent>
        </Card>

        {/* Exact saved StyleRule card */}
        <Card className="gap-4 border-success/35 bg-success-soft/65 py-5">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 py-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-success">
              <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
              Regla guardada y aplicada en v2
            </span>
            <Badge variant="success">Activa · video</Badge>
          </CardHeader>

          <CardContent className="flex flex-col gap-3.5 py-0">
            <p className="text-sm leading-relaxed text-foreground">
              En los reels de proceso de pizza, abrir con la pizza entrando al horno en los primeros
              3 segundos cuando el lote incluya ese plano.
            </p>

            <Separator className="bg-success/20" />

            <dl className="flex flex-col gap-1.5 font-mono text-xs text-muted-foreground">
              <div className="flex items-center justify-between gap-3">
                <dt translate="no">id</dt>
                <dd translate="no" className="truncate text-foreground">
                  rul_01M9HVV1WWDJ16CQW2SEX4CN5S
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt translate="no">source.kind</dt>
                <dd translate="no" className="text-foreground">
                  &quot;correction&quot;
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt translate="no">contentId</dt>
                <dd translate="no" className="truncate text-foreground">
                  cnt_01M9HVSFDJ713KNY193AW061VN
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
