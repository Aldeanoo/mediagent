"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";
import type { AnalyticsReport } from "@mos/schemas";
import { ManualPreparation } from "./manual-preparation";
import {
  dateLabel, downloadText, editorialMarkdown, jobLabel, metricLabels, numberLabel, pieceLabel,
  qaLabel, renderLabel, socialMessage, trafficMessages,
} from "./report-format";

function Traffic({ traffic }: { traffic: AnalyticsReport["traffic"] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Tráfico web</CardTitle>
        <CardDescription>
          {traffic.source} · Consulta del {dateLabel(traffic.checkedAt)}
          {"siteId" in traffic && <span className="block break-all">Sitio {traffic.siteId}</span>}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {traffic.status === "disconnected" && (
          <p className="text-sm text-ink-muted">Umami sin conectar. Asocia un sitio a este negocio en la configuración del servidor.</p>
        )}
        {traffic.status === "error" && <p role="alert" className="text-sm text-ink">{trafficMessages[traffic.reason]}</p>}
        {traffic.status === "empty" && <p className="text-sm text-ink-muted">Umami no registró actividad en este periodo.</p>}
        {traffic.status === "ready" && (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {(Object.keys(metricLabels) as Array<keyof typeof metricLabels>).map((key) => (
              <div key={key} className="flex flex-col-reverse justify-end gap-1 rounded-xl border border-border bg-canvas p-3">
                <dt className="text-xs text-ink-muted">{metricLabels[key]}</dt>
                <dd className="break-words font-display text-2xl font-semibold tabular-nums text-ink">{numberLabel(traffic.metrics[key])}</dd>
              </div>
            ))}
          </dl>
        )}
      </CardContent>
    </Card>
  );
}

function Operations({ operations }: { operations: AnalyticsReport["operations"] }) {
  const { pieces, renders, jobs, source } = operations;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Operaciones editoriales</CardTitle>
        <CardDescription>Fuente · {source}. Estado registrado al generar el informe.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm text-ink-muted">
        {!pieces.length && !renders.length && !jobs.length ? (
          <p>Sin operaciones registradas en el periodo.</p>
        ) : (
          <>
            <details className="rounded-lg border border-border p-3">
              <summary className="cursor-pointer font-medium text-ink">Piezas vinculadas al periodo · {pieces.length}</summary>
              <ul className="mt-2 divide-y divide-border">
                {pieces.map((piece) => (
                  <li key={piece.id} className="py-2">
                    <a className="font-medium text-ink underline underline-offset-2" href={`/app/studio/${piece.id}`}>{piece.title}</a>
                    {" · "}{pieceLabel(piece.status)}
                    <span className="block break-all text-xs">{piece.id} · Actualización {dateLabel(piece.updatedAt)}</span>
                  </li>
                ))}
              </ul>
            </details>
            <details className="rounded-lg border border-border p-3">
              <summary className="cursor-pointer font-medium text-ink">Entregables renderizados · {renders.length}</summary>
              <ul className="mt-2 divide-y divide-border">
                {renders.map((file) => (
                  <li key={file.id} className="py-2">
                    <span className="font-medium text-ink">{renderLabel(file.kind)}</span>
                    {" · "}{qaLabel(file)}
                    {file.renderSeconds !== undefined && <> · Render de {numberLabel(file.renderSeconds)} s</>}
                    <span className="block break-all text-xs">{file.id} · {file.revisionId} · {dateLabel(file.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </details>
            <details className="rounded-lg border border-border p-3">
              <summary className="cursor-pointer font-medium text-ink">Trabajos iniciados o terminados · {jobs.length}</summary>
              <ul className="mt-2 divide-y divide-border">
                {jobs.map((job) => (
                  <li key={job.id} className="py-2">
                    <span className="font-medium text-ink">{jobLabel(job)}</span>
                    {job.elapsedSeconds !== undefined && <> · {numberLabel(job.elapsedSeconds)} s desde el alta, con espera incluida</>}
                    <span className="block break-all text-xs">{job.id} · {dateLabel(job.finishedAt ?? job.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </details>
          </>
        )}
        <p>{socialMessage}</p>
      </CardContent>
    </Card>
  );
}

type LoadState = { status: "loading" | "error" } | { status: "ready"; report: AnalyticsReport };
const fieldClass = "rounded-lg border border-border bg-panel px-3 py-2 text-sm text-ink";

export function AnalyticsDashboard({ businessId }: { businessId: string }) {
  const [days, setDays] = useState("30");
  const [requestNumber, setRequestNumber] = useState(0);
  const [state, setState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    let active = true;
    void api.analyticsReport(businessId, days).then((report) => {
      if (active) setState(report.businessId === businessId ? { status: "ready", report } : { status: "error" });
    }).catch(() => {
      if (active) setState({ status: "error" });
    });
    return () => { active = false; };
  }, [businessId, days, requestNumber]);

  const report = state.status === "ready" ? state.report : undefined;
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm font-medium text-ink">
          Periodo
          <select className={fieldClass} value={days} onChange={(event) => {
            setDays(event.target.value);
            setState({ status: "loading" });
          }}>
            <option value="7">Últimos 7 días</option>
            <option value="30">Últimos 30 días</option>
            <option value="90">Últimos 90 días</option>
          </select>
        </label>
        <Button type="button" variant="outline" disabled={state.status === "loading"} onClick={() => {
          setState({ status: "loading" });
          setRequestNumber((previous) => previous + 1);
        }}>Actualizar</Button>
        {report && (
          <Button type="button" variant="outline" onClick={() => downloadText(
            `informe-editorial-${report.businessId}-${report.period.end.slice(0, 10)}.md`, editorialMarkdown(report), "text/markdown;charset=utf-8",
          )}>Descargar informe</Button>
        )}
      </div>
      {state.status === "loading" && <p role="status" className="text-sm text-ink-muted">Consultando datos del negocio…</p>}
      {state.status === "error" && <p role="alert" className="text-sm text-ink">No se pudo consultar el informe. Actualiza para volver a intentarlo.</p>}
      {report && (
        <>
          <p className="text-sm text-ink-muted">
            <strong className="font-medium text-ink">{report.businessName}</strong> · {dateLabel(report.period.start)} — {dateLabel(report.period.end)}
          </p>
          <Traffic traffic={report.traffic} />
          <Operations operations={report.operations} />
          <ManualPreparation businessId={businessId} preparation={report.manualPreparation} />
        </>
      )}
    </>
  );
}
