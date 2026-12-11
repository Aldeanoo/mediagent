"use client";

import { useEffect, useState } from "react";
import { AlertCircle, Download, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import type { AnalyticsReport } from "@mos/schemas";
import {
  CopyableId,
  ErrorBanner,
  LoadingSkeleton,
} from "@/components/studio/ui-primitives";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api } from "@/lib/api";
import { ManualPreparation } from "./manual-preparation";
import {
  dateLabel,
  downloadText,
  editorialMarkdown,
  jobLabel,
  metricLabels,
  numberLabel,
  pieceLabel,
  qaLabel,
  renderLabel,
  socialMessage,
  trafficMessages,
} from "./report-format";

const nativeSelectClass =
  "flex h-9 rounded-md border border-input bg-card px-3 py-1 text-sm text-foreground shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

function Traffic({ traffic }: { traffic: AnalyticsReport["traffic"] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-sans text-base font-semibold">Tráfico web</CardTitle>
        <CardDescription className="tabular-nums">
          {traffic.source} · Consulta del {dateLabel(traffic.checkedAt)}
          {"siteId" in traffic ? (
            <span className="block break-all font-mono text-[11px] pt-0.5">
              Sitio {traffic.siteId}
            </span>
          ) : null}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {traffic.status === "disconnected" ? (
          <p className="text-sm text-muted-foreground">
            Umami sin conectar. Asocia un sitio a este negocio en la configuración del servidor.
          </p>
        ) : null}
        {traffic.status === "error" ? (
          <Alert variant="destructive" className="border-destructive/30 bg-destructive/5 py-2.5">
            <AlertCircle aria-hidden="true" />
            <AlertDescription className="text-xs text-destructive">
              {trafficMessages[traffic.reason]}
            </AlertDescription>
          </Alert>
        ) : null}
        {traffic.status === "empty" ? (
          <p className="text-sm text-muted-foreground">
            Umami no registró actividad en este periodo.
          </p>
        ) : null}
        {traffic.status === "ready" ? (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {(Object.keys(metricLabels) as Array<keyof typeof metricLabels>).map((key) => (
              <div
                key={key}
                className="flex flex-col-reverse justify-end gap-1 rounded-lg border border-border bg-secondary/40 p-3.5"
              >
                <dt className="text-xs text-muted-foreground">{metricLabels[key]}</dt>
                <dd className="break-words font-mono text-2xl font-semibold tabular-nums text-foreground">
                  {numberLabel(traffic.metrics[key])}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
      </CardContent>
    </Card>
  );
}

function Operations({ operations }: { operations: AnalyticsReport["operations"] }) {
  const { pieces, renders, jobs, source } = operations;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="font-sans text-base font-semibold">
          Operaciones editoriales
        </CardTitle>
        <CardDescription>
          Fuente · {source}. Estado registrado al generar el informe.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm text-muted-foreground">
        {!pieces.length && !renders.length && !jobs.length ? (
          <p>Sin operaciones registradas en el periodo.</p>
        ) : (
          <>
            <details className="rounded-lg border border-border bg-background/60 p-3.5">
              <summary className="cursor-pointer font-medium text-foreground">
                Piezas vinculadas al periodo · {pieces.length}
              </summary>
              {pieces.length > 0 ? (
                <div className="mt-3 rounded-md border border-border overflow-hidden bg-card">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="pl-3">Pieza</TableHead>
                        <TableHead>Estado</TableHead>
                        <TableHead className="pr-3 text-right">Identificador</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pieces.map((piece) => (
                        <TableRow key={piece.id}>
                          <TableCell className="pl-3 whitespace-normal">
                            <a
                              className="font-medium text-foreground hover:text-primary underline underline-offset-4"
                              href={`/app/studio/${piece.id}`}
                            >
                              {piece.title}
                            </a>
                            <span className="block text-[11px] text-muted-foreground font-mono tabular-nums">
                              Actualización {dateLabel(piece.updatedAt)}
                            </span>
                          </TableCell>
                          <TableCell className="text-xs text-foreground">
                            {pieceLabel(piece.status)}
                          </TableCell>
                          <TableCell className="pr-3 text-right">
                            <CopyableId label="ID pieza" value={piece.id} compact />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : null}
            </details>

            <details className="rounded-lg border border-border bg-background/60 p-3.5">
              <summary className="cursor-pointer font-medium text-foreground">
                Entregables renderizados · {renders.length}
              </summary>
              {renders.length > 0 ? (
                <ul className="mt-2 divide-y divide-border">
                  {renders.map((file) => (
                    <li key={file.id} className="py-2">
                      <span className="font-medium text-foreground">
                        {renderLabel(file.kind)}
                      </span>
                      {" · "}
                      {qaLabel(file)}
                      {file.renderSeconds !== undefined ? (
                        <> · Render de {numberLabel(file.renderSeconds)} s</>
                      ) : null}
                      <span className="block break-all font-mono text-[11px] text-muted-foreground tabular-nums">
                        {file.id} · {file.revisionId} · {dateLabel(file.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </details>

            <details className="rounded-lg border border-border bg-background/60 p-3.5">
              <summary className="cursor-pointer font-medium text-foreground">
                Trabajos iniciados o terminados · {jobs.length}
              </summary>
              {jobs.length > 0 ? (
                <ul className="mt-2 divide-y divide-border">
                  {jobs.map((job) => (
                    <li key={job.id} className="py-2">
                      <span className="font-medium text-foreground">{jobLabel(job)}</span>
                      {job.elapsedSeconds !== undefined ? (
                        <> · {numberLabel(job.elapsedSeconds)} s desde el alta, con espera incluida</>
                      ) : null}
                      <span className="block break-all font-mono text-[11px] text-muted-foreground tabular-nums">
                        {job.id} · {dateLabel(job.finishedAt ?? job.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </details>
          </>
        )}
        <p className="text-xs">{socialMessage}</p>
      </CardContent>
    </Card>
  );
}

type LoadState =
  | { status: "loading" | "error" }
  | { status: "ready"; report: AnalyticsReport };

export function AnalyticsDashboard({ businessId }: { businessId: string }) {
  const [days, setDays] = useState("30");
  const [requestNumber, setRequestNumber] = useState(0);
  const [state, setState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    let active = true;
    void api
      .analyticsReport(businessId, days)
      .then((report) => {
        if (active) {
          setState(
            report.businessId === businessId
              ? { status: "ready", report }
              : { status: "error" }
          );
        }
      })
      .catch(() => {
        if (active) setState({ status: "error" });
      });
    return () => {
      active = false;
    };
  }, [businessId, days, requestNumber]);

  const report = state.status === "ready" ? state.report : undefined;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="analytics-period">Periodo</Label>
          <select
            id="analytics-period"
            className={nativeSelectClass}
            value={days}
            onChange={(event) => {
              setDays(event.target.value);
              setState({ status: "loading" });
            }}
          >
            <option value="7">Últimos 7 días</option>
            <option value="30">Últimos 30 días</option>
            <option value="90">Últimos 90 días</option>
          </select>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9"
          disabled={state.status === "loading"}
          onClick={() => {
            setState({ status: "loading" });
            setRequestNumber((previous) => previous + 1);
          }}
        >
          <RefreshCw aria-hidden="true" data-icon="inline-start" />
          Actualizar
        </Button>

        {report ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9"
            onClick={() => {
              downloadText(
                `informe-editorial-${report.businessId}-${report.period.end.slice(0, 10)}.md`,
                editorialMarkdown(report),
                "text/markdown;charset=utf-8"
              );
              toast.success("Informe editorial descargado");
            }}
          >
            <Download aria-hidden="true" data-icon="inline-start" />
            Descargar informe
          </Button>
        ) : null}
      </div>

      {state.status === "loading" ? (
        <div className="flex flex-col gap-3">
          <p role="status" className="text-xs text-muted-foreground">
            Consultando datos del negocio…
          </p>
          <LoadingSkeleton rows={2} />
        </div>
      ) : null}

      {state.status === "error" ? (
        <ErrorBanner
          message="No se pudo consultar el informe. Actualiza para volver a intentarlo."
          onRetry={() => {
            setState({ status: "loading" });
            setRequestNumber((previous) => previous + 1);
          }}
        />
      ) : null}

      {report ? (
        <div className="flex flex-col gap-5">
          <p className="text-sm text-muted-foreground tabular-nums">
            <strong className="font-medium text-foreground">{report.businessName}</strong> ·{" "}
            {dateLabel(report.period.start)} — {dateLabel(report.period.end)}
          </p>
          <Traffic traffic={report.traffic} />
          <Operations operations={report.operations} />
          <ManualPreparation businessId={businessId} preparation={report.manualPreparation} />
        </div>
      ) : null}
    </div>
  );
}
