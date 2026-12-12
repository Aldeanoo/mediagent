"use client";

import { useState } from "react";
import { ArrowUpRight, ChevronDown, FileUp } from "lucide-react";
import type { AnalyticsFileImportBody, AnalyticsFileImportResult, CsvImportProvider } from "@mos/schemas";
import { Button } from "@/components/ui/button";
import { PAGE_SUBNAV_SCROLL_MARGIN } from "@/components/workspace/page-subnav";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { api } from "@/lib/api";

const metaUrl = "https://business.facebook.com/latest/insights/content";
const guides = [
  {
    key: "instagram", name: "Instagram", url: metaUrl, service: "Meta Business Suite",
    requirement: "Cuenta profesional de Instagram vinculada al negocio y acceso a sus estadísticas.",
    steps: ["Abre Estadísticas → Contenido en Meta Business Suite desde un ordenador.", "Selecciona la cuenta de Instagram y un periodo de 28 días.", "Pulsa Exportar datos y elige las publicaciones y métricas. Descarga el CSV o la hoja XLSX si está disponible."],
  },
  {
    key: "facebook", name: "Facebook", url: metaUrl, service: "Meta Business Suite",
    requirement: "Acceso a las estadísticas de una página de Facebook.",
    steps: ["Abre Estadísticas → Contenido en Meta Business Suite y selecciona tu página.", "Elige un periodo de 28 días y pulsa Exportar datos.", "Selecciona las métricas de publicaciones y descarga el CSV o la hoja XLSX si está disponible."],
  },
  {
    key: "tiktok", name: "TikTok", url: "https://www.tiktok.com/tiktokstudio/analytics", service: "TikTok Studio",
    requirement: "Una cuenta con acceso a las analíticas de sus propias publicaciones.",
    steps: ["Abre TikTok Studio en un navegador de escritorio y entra en Analíticas.", "Selecciona Contenido y elige los últimos 28 días si el selector ofrece ese rango.", "Si aparece Descargar datos o Exportar, guarda el CSV o la hoja XLSX. En cuentas de empresa también puedes descargar el resumen desde Business Suite → Analíticas."],
  },
  {
    key: "youtube", name: "YouTube", url: "https://studio.youtube.com/", service: "YouTube Studio",
    requirement: "Acceso a las estadísticas del canal en YouTube Studio.",
    steps: ["Abre YouTube Studio y selecciona Estadísticas → Modo avanzado o Ver más.", "Elige un periodo de 28 días y el desglose por contenido.", "Pulsa Exportar vista actual → CSV. Si recibes un ZIP, descomprímelo y sube Table data.csv (Datos de tabla)."],
  },
] as const;

function readFile(file: File): Promise<AnalyticsFileImportBody["files"][number]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, base64: String(reader.result).split(",")[1] ?? "" });
    reader.onerror = () => reject(new Error("No se pudo leer " + file.name + "."));
    reader.readAsDataURL(file);
  });
}

export function ImportStatistics({ businessId, onSaved }: { businessId: string; onSaved: () => void }) {
  const [files, setFiles] = useState<AnalyticsFileImportBody["files"]>([]);
  const [hint, setHint] = useState<CsvImportProvider>();
  const [review, setReview] = useState<AnalyticsFileImportResult>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(selected: typeof files, confirm: boolean, providerHint?: CsvImportProvider) {
    setBusy(true);
    setError("");
    try {
      const result = await api.importAnalyticsFiles(businessId, { files: selected, confirm, providerHint });
      setReview(result);
      if (result.saved) onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudieron procesar los archivos.");
    } finally {
      setBusy(false);
    }
  }

  async function select(selected: File[]) {
    if (!selected.length || busy) return;
    setReview(undefined);
    setError("");
    setFiles([]);
    if (selected.length > 10 || selected.reduce((total, file) => total + file.size, 0) > 8 * 1024 ** 2) {
      setError("Selecciona hasta 10 archivos y 8 MB en total.");
      return;
    }
    setBusy(true);
    try {
      const prepared = await Promise.all(selected.map(readFile));
      setFiles(prepared);
      await submit(prepared, false, hint);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No se pudieron abrir los archivos.");
      setBusy(false);
    }
  }

  return (
    <Card id="importar-estadisticas" className={`${PAGE_SUBNAV_SCROLL_MARGIN} min-w-0`}>
      <CardHeader>
        <CardTitle as="h2" className="flex items-center gap-2 text-base font-semibold">
          <FileUp aria-hidden="true" className="size-4 shrink-0 text-primary" />
          Importar estadísticas
        </CardTitle>
        <CardDescription>Sube los informes de tus redes para conservar métricas como alcance, guardados y retención cuando el archivo las incluya.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="grid gap-2 sm:grid-cols-2 sm:items-start">
          {guides.map((guide) => (
            <details key={guide.key} id={"red-" + guide.key} className={`group ${PAGE_SUBNAV_SCROLL_MARGIN} rounded-lg border`}>
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 text-sm font-medium outline-offset-2">
                {guide.name}<ChevronDown aria-hidden="true" className="size-4 text-muted-foreground transition-transform duration-150 group-open:rotate-180" />
              </summary>
              <div className="flex flex-col gap-3 border-t px-3 py-3 text-sm text-muted-foreground">
                <p>{guide.requirement}</p>
                <ol className="ml-5 flex list-decimal flex-col gap-2">{guide.steps.map((step) => <li key={step}>{step}</li>)}</ol>
                <a className="inline-flex min-h-9 w-fit items-center gap-1 font-medium text-primary underline underline-offset-4" href={guide.url} target="_blank" rel="noreferrer">
                  Abrir {guide.service}<ArrowUpRight aria-hidden="true" className="size-4" />
                </a>
              </div>
            </details>
          ))}
        </div>
        <div
          className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-input bg-muted/40 p-5 text-center"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            void select(Array.from(event.dataTransfer.files));
          }}
        >
          <FileUp aria-hidden="true" className="size-5 text-muted-foreground" />
          <span className="text-sm font-medium">Arrastra tus archivos aquí</span>
          <span id="analytics-files-help" className="text-xs text-muted-foreground">CSV o XLSX · Hasta 10 archivos y 8 MB en total</span>
          <Button type="button" className="relative mt-1 focus-within:ring-2 focus-within:ring-ring" asChild>
            <label>
              Seleccionar archivos
              <input
                type="file" aria-label="Seleccionar archivos" aria-describedby="analytics-files-help"
                accept=".csv,.xlsx" multiple disabled={busy}
                className="absolute inset-0 size-full cursor-pointer opacity-0"
                onChange={(event) => {
                  const selected = Array.from(event.currentTarget.files ?? []);
                  event.currentTarget.value = "";
                  void select(selected);
                }}
              />
            </label>
          </Button>
        </div>
        {busy && <p role="status" className="text-sm text-muted-foreground">Procesando archivos…</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {review && (
          <section aria-labelledby="analytics-import-review" className="flex flex-col gap-3" aria-busy={busy}>
            <h3 id="analytics-import-review" className="text-sm font-semibold">{review.saved ? "Estadísticas importadas" : "Resumen de importación"}</h3>
            <ul className="divide-y rounded-lg border">
              {review.files.map((file, index) => (
                <li key={file.fileName + index} className="flex flex-col gap-1 px-3 py-2 text-sm">
                  <span className="break-all font-medium">{file.fileName}</span>
                  <span className="text-muted-foreground">
                    {guides.find((guide) => guide.key === file.provider)?.name ?? (file.provider === "meta" ? "Meta Business Suite" : "Red sin identificar")} · {file.rows} {file.rows === 1 ? "fila" : "filas"} · {file.posts} {file.posts === 1 ? "publicación" : "publicaciones"}
                  </span>
                  {file.periodStart && <span className="text-xs text-muted-foreground">{file.periodStart} a {file.periodEnd}</span>}
                  {file.warnings.map((warning) => <p key={warning} className="text-xs text-muted-foreground">{warning}</p>)}
                </li>
              ))}
            </ul>
            {!review.saved && review.files.some((file) => !file.rows) && (
              <Field className="max-w-56">
                <FieldLabel htmlFor="analytics-provider-hint">Ayuda para identificar la red</FieldLabel>
                <select
                  id="analytics-provider-hint" value={hint ?? ""} disabled={busy}
                  className="min-h-9 rounded-md border border-input bg-background px-2 text-sm"
                  onChange={(event) => {
                    const provider = guides.find((guide) => guide.key === event.target.value)?.key;
                    setHint(provider);
                    void submit(files, false, provider);
                  }}
                >
                  <option value="">Detección automática</option>
                  {guides.map((guide) => <option key={guide.key} value={guide.key}>{guide.name}</option>)}
                </select>
              </Field>
            )}
            {!review.saved && <Button className="self-start" disabled={busy || !review.files.some((file) => file.rows)} onClick={() => void submit(files, true, hint)}>Confirmar importación</Button>}
          </section>
        )}
      </CardContent>
    </Card>
  );
}
