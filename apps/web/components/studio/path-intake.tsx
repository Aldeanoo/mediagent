"use client";

import * as React from "react";
import Link from "next/link";
import { LocalFolderPath, PathPreviewResult, type Device, type Job } from "@mos/schemas";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { api } from "@/lib/api";
import { intakeError } from "@/lib/intake-upload";
import { formatBytes, formatDuration } from "@/lib/utils";

type Preview = { jobId: string; data: typeof PathPreviewResult._output };
const terminal = new Set(["completed", "failed", "cancelled"]);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function PathIntake({ businessId, active, onBatch, onQueued }: {
  businessId: string; active: boolean; onBatch(job: Job): void; onQueued(): void;
}) {
  const [devices, setDevices] = React.useState<Device[]>();
  const [deviceId, setDeviceId] = React.useState("");
  const [path, setPath] = React.useState("");
  const [recursive, setRecursive] = React.useState(false);
  const [proxies, setProxies] = React.useState(false);
  const [contactSheets, setContactSheets] = React.useState(false);
  const [preview, setPreview] = React.useState<Preview>();
  const [job, setJob] = React.useState<{ id: string; phase: "preview" | "import" }>();
  const [working, setWorking] = React.useState(false);
  const [status, setStatus] = React.useState({ progress: 0, label: "" });
  const [error, setError] = React.useState("");
  const [deviceError, setDeviceError] = React.useState("");
  const [invalid, setInvalid] = React.useState(false);
  const pathInput = React.useRef<HTMLInputElement>(null);
  const prefix = React.useId();
  const device = devices?.find(({ id }) => id === deviceId);
  const batchCallback = React.useRef(onBatch);
  React.useEffect(() => { batchCallback.current = onBatch; }, [onBatch]);

  React.useEffect(() => {
    if (!active) return;
    let disposed = false;
    async function refresh() {
      try {
        const linked = (await api.listDevices(businessId)).filter(({ revokedAt }) => !revokedAt);
        if (disposed) return;
        setDevices(linked);
        setDeviceError("");
        setDeviceId((current) => linked.some(({ id }) => id === current) ? current :
          linked.find(({ workerOnline }) => workerOnline)?.id ?? linked[0]?.id ?? "");
      } catch (reason) { if (!disposed) setDeviceError(intakeError(reason)); }
    }
    void refresh();
    const timer = setInterval(() => void refresh(), 10_000);
    return () => { disposed = true; clearInterval(timer); };
  }, [businessId, active]);

  React.useEffect(() => {
    if (!job) return;
    let disposed = false;
    async function poll(current: NonNullable<typeof job>) {
      if (api.isMock) await sleep(350);
      while (!disposed) {
        try {
          const next = await api.getJob(current.id);
          if (disposed) return;
          if (next.businessId !== businessId || next.type !== "import_path") throw new Error("El estado del trabajo no corresponde a esta carpeta.");
          setStatus({ progress: next.progress, label: next.progressLabel ?? (next.status === "queued" ? "Esperando al equipo…" : "Leyendo archivos…") });
          if (terminal.has(next.status)) {
            if (next.status !== "completed") {
              setError(next.error?.message ?? "Se canceló el trabajo. Solicita otra vista previa.");
            } else if (current.phase === "preview") {
              setPreview({ jobId: next.id, data: PathPreviewResult.parse(next.result) });
            } else {
              batchCallback.current(next);
            }
            setJob(undefined);
            return;
          }
        } catch (reason) {
          if (!disposed) setStatus((current) => ({ ...current, label: `${intakeError(reason)} Volviendo a consultar…` }));
        }
        await sleep(1500);
      }
    }
    void poll(job);
    return () => { disposed = true; };
  }, [businessId, job]);

  function reset() {
    setInvalid(false);
    setPreview(undefined);
    setError("");
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (working || job || !device) return;
    setError("");
    const validated = LocalFolderPath.safeParse(path);
    if (!validated.success) {
      setInvalid(true);
      setError("Introduce una ruta absoluta a una carpeta del equipo.");
      pathInput.current?.focus();
      return;
    }
    setWorking(true);
    setStatus({ progress: 0, label: "Enviando al equipo…" });
    try {
      const handle = preview
        ? await api.importPath(businessId, { previewJobId: preview.jobId, confirmed: true, proxies, contactSheets })
        : await api.previewPath(businessId, { deviceId, path: validated.data, recursive, requestId: crypto.randomUUID() });
      setJob({ id: handle.jobId, phase: preview ? "import" : "preview" });
      onQueued();
    } catch (reason) { setError(intakeError(reason)); }
    finally { setWorking(false); }
  }

  const locked = working || !!job;
  return (
    <form onSubmit={submit} className="flex min-w-0 flex-col gap-4">
      {deviceError && <p role="alert" className="text-sm text-destructive">{deviceError}</p>}
      {!devices && !deviceError && <p role="status" className="text-sm">Buscando equipos vinculados…</p>}
      {devices?.length === 0 && (
        <div className="flex flex-col gap-2 rounded-lg border p-4 text-sm">
          <strong>Vincula un equipo para leer la carpeta</strong>
          <p>Genera un código en <Link href="/app/settings" className="font-medium underline underline-offset-4">Configuración</Link> y ejecuta <code>marketing-os link --code CÓDIGO</code> en el equipo que tiene los archivos. Sincroniza el negocio y arranca <code>marketing-os worker</code>.</p>
        </div>
      )}
      {!!devices?.length && (
        <FieldGroup className="gap-4">
          <Field>
            <FieldLabel htmlFor={prefix + "-device"}>Equipo vinculado</FieldLabel>
            <select id={prefix + "-device"} name="device" value={deviceId} disabled={locked}
              className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring"
              onChange={(event) => { setDeviceId(event.target.value); reset(); }}
            >
              {devices.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.workerOnline ? "En línea" : "Desconectado"}</option>)}
            </select>
            {device && !device.workerOnline && <FieldDescription>El trabajo esperará a que el equipo esté en línea.</FieldDescription>}
          </Field>
          <Field data-invalid={invalid}>
            <FieldLabel htmlFor={prefix + "-path"}>Ruta de la carpeta</FieldLabel>
            <Input ref={pathInput} id={prefix + "-path"} name="path" value={path} aria-invalid={invalid || undefined}
              aria-describedby={prefix + "-help" + (invalid ? " " + prefix + "-error" : "")} disabled={locked} autoComplete="off" spellCheck={false}
              placeholder={"C:\\Users\\…\\Videos\\lote-12"}
              onChange={(event) => { setPath(event.target.value); reset(); }} />
            <FieldDescription id={prefix + "-help"}>Pega la ruta tal como aparece en el equipo. Los originales se quedan en su carpeta.</FieldDescription>
          </Field>
          <label className="flex min-h-8 items-center gap-2 text-sm">
            <input type="checkbox" className="accent-primary" checked={recursive} disabled={locked} onChange={(event) => { setRecursive(event.target.checked); reset(); }} /> Incluir subcarpetas
          </label>
        </FieldGroup>
      )}
      {preview && (
        <section className="flex min-w-0 flex-col gap-3" aria-labelledby={prefix + "-preview"}>
          <h3 id={prefix + "-preview"} className="text-sm font-semibold">Vista previa · {preview.data.files.length} archivos</h3>
          {preview.data.files.length ? (
            <div className="max-h-44 overflow-auto rounded-lg border">
              <table className="w-full table-fixed text-left text-xs">
                <thead className="border-b bg-muted/50"><tr><th scope="col" className="p-2">Archivo</th><th scope="col" className="w-20 p-2">Tamaño</th><th scope="col" className="w-20 p-2">Duración</th></tr></thead>
                <tbody className="divide-y">
                  {preview.data.files.map((file) => <tr key={file.name}>
                    <td className="break-all p-2">{file.name}</td>
                    <td className="p-2 tabular-nums">{formatBytes(file.sizeBytes)}</td>
                    <td className="p-2 tabular-nums">{file.durationSec === undefined ? "—" : formatDuration(file.durationSec)}</td>
                  </tr>)}
                </tbody>
              </table>
            </div>
          ) : <p className="text-sm text-muted-foreground">No se encontraron archivos multimedia compatibles.</p>}
          {!!preview.data.files.length && (
            <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
              <legend className="text-sm font-medium">Derivados opcionales de vídeo</legend>
              <label className="flex min-h-8 items-center gap-2 text-sm"><input type="checkbox" className="accent-primary" checked={proxies} disabled={locked} onChange={(event) => setProxies(event.target.checked)} /> Generar proxies</label>
              <label className="flex min-h-8 items-center gap-2 text-sm"><input type="checkbox" className="accent-primary" checked={contactSheets} disabled={locked} onChange={(event) => setContactSheets(event.target.checked)} /> Generar hojas de contacto</label>
            </fieldset>
          )}
        </section>
      )}
      {locked && <div className="flex flex-col gap-2">
        <Progress aria-label="Progreso del equipo" value={status.progress * 100} />
        <p role="status" className="text-sm text-muted-foreground">{status.label}</p>
      </div>}
      {error && <p id={prefix + "-error"} role="alert" className="text-sm text-destructive">{error}</p>}
      {device && <div className="flex flex-wrap justify-end gap-2">
        {preview && <Button type="button" variant="outline" disabled={locked} onClick={reset}>Actualizar vista previa</Button>}
        <Button type="submit" disabled={locked || (!!preview && !preview.data.files.length)}>
          {preview ? "Confirmar importación" : "Ver vista previa"}
        </Button>
      </div>}
    </form>
  );
}
