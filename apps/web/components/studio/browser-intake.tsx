"use client";

import * as React from "react";
import { FolderOpen, Upload } from "lucide-react";
import { MAX_PATH_IMPORT_FILES, type Job } from "@mos/schemas";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { api } from "@/lib/api";
import { droppedMedia, fileIssue, intakeError, loadUploadSession, MEDIA_ACCEPT, uploadIntakeFile, type UploadSession } from "@/lib/intake-upload";
import { cn, formatBytes } from "@/lib/utils";

interface QueueItem {
  id: string;
  file: File;
  session: UploadSession;
  progress: number;
  status: "pending" | "running" | "failed" | "done" | "invalid";
  error?: string;
  assetId?: string;
}

export function BrowserIntake({ businessId, onBatch, onBusy }: {
  businessId: string; onBatch(job: Job): void; onBusy(busy: boolean): void;
}) {
  const [queue, setQueue] = React.useState<QueueItem[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);
  const [message, setMessage] = React.useState("");
  const [error, setError] = React.useState("");
  const input = React.useRef<HTMLInputElement>(null);
  const folder = React.useRef<HTMLInputElement>(null);
  const controller = React.useRef<AbortController | null>(null);
  const requestId = React.useRef<string | null>(null);
  const added = React.useRef(new Set<string>());
  React.useEffect(() => () => controller.current?.abort(), []);

  function add(files: File[]) {
    const newItems: QueueItem[] = [];
    for (const file of files) {
      if (added.current.size >= MAX_PATH_IMPORT_FILES) {
        setError("Puedes añadir hasta 500 archivos por lote.");
        break;
      }
      const key = JSON.stringify([file.webkitRelativePath || file.name, file.size, file.lastModified]);
      if (added.current.has(key)) continue;
      const error = fileIssue(file);
      added.current.add(key);
      newItems.push({ id: key, file, session: loadUploadSession(businessId, file), progress: 0, status: error ? "invalid" : "pending", error });
    }
    setQueue((current) => [...current, ...newItems]);
    setMessage(newItems.length ? `${newItems.length} ${newItems.length === 1 ? "archivo" : "archivos"} en la cola.` : "La selección no añadió archivos.");
  }

  function update(id: string, patch: Partial<QueueItem>) {
    setQueue((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));
  }

  async function run() {
    if (controller.current) return;
    const active = new AbortController();
    controller.current = active;
    setError("");
    setBusy(true);
    onBusy(true);
    const assetIds = queue.flatMap((item) => item.assetId ?? []);
    let remaining = 0;
    try {
      for (const item of queue) {
        if (item.status === "done" || item.status === "invalid") continue;
        if (active.signal.aborted) { remaining++; continue; }
        update(item.id, { status: "running", error: undefined });
        try {
          const asset = await uploadIntakeFile(businessId, item.file, item.session,
            (progress) => update(item.id, { progress }), active.signal);
          update(item.id, { status: "done", assetId: asset.id, progress: 1 });
          assetIds.push(asset.id);
        } catch (reason) {
          remaining++;
          update(item.id, { status: "failed", error: active.signal.aborted ? "Subida en pausa." : intakeError(reason) });
        }
      }
      setMessage(remaining ? `Registrados: ${assetIds.length} · Pendientes: ${remaining}` :
        assetIds.length === 1 ? "1 archivo registrado." : `${assetIds.length} archivos registrados.`);
      if (assetIds.length && !remaining) {
        requestId.current ??= crypto.randomUUID();
        const job = await api.saveBrowserBatch(businessId, { requestId: requestId.current, assetIds });
        onBatch(job);
      }
    } catch (reason) {
      setError(intakeError(reason));
    } finally {
      controller.current = null;
      setBusy(false);
      onBusy(false);
    }
  }

  const saveOnly = queue.some((item) => item.status === "done") && !queue.some((item) => item.status === "pending" || item.status === "failed");
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div
        className={cn("flex flex-col items-center gap-3 rounded-lg border border-dashed p-5 text-center", dragging && "border-primary bg-accent")}
        onDragOver={(event) => { event.preventDefault(); if (!busy) setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (!busy) void droppedMedia(event.dataTransfer).then(add).catch(() => setError("No se pudo leer la carpeta. Prueba con Elegir carpeta."));
        }}
      >
        <Upload aria-hidden="true" className="size-5 text-muted-foreground" />
        <p className="text-sm font-medium">Arrastra vídeos, fotos, audio o carpetas</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button type="button" variant="outline" onClick={() => input.current?.click()} disabled={busy}>Elegir archivos</Button>
          <Button type="button" variant="outline" onClick={() => folder.current?.click()} disabled={busy}>
            <FolderOpen aria-hidden="true" data-icon="inline-start" /> Elegir carpeta
          </Button>
        </div>
        <input hidden ref={input} type="file" aria-label="Archivos multimedia" accept={MEDIA_ACCEPT} multiple onChange={(event) => {
          add(Array.from(event.currentTarget.files ?? []));
          event.currentTarget.value = "";
        }} />
        <input hidden ref={folder} type="file" aria-label="Carpeta multimedia" multiple webkitdirectory="" onChange={(event) => {
          add(Array.from(event.currentTarget.files ?? []));
          event.currentTarget.value = "";
        }} />
      </div>
      <p className="text-sm text-muted-foreground">El plan gratuito admite 50&nbsp;MB por archivo. Para tomas 4K más pesadas, usa la ruta de un equipo vinculado.</p>
      {queue.length > 0 && (
        <ul aria-label="Cola de subida" className="max-h-52 divide-y overflow-auto rounded-lg border">
          {queue.map(({ id, file, session, status, progress, error }) => (
            <li key={id} className="flex flex-col gap-2 p-3 [content-visibility:auto]">
              <div className="flex items-start justify-between gap-3 text-sm">
                <span className="min-w-0 break-all font-medium">{file.webkitRelativePath || file.name}</span>
                <span className="shrink-0 text-muted-foreground tabular-nums">{formatBytes(file.size)}</span>
              </div>
              <Progress value={progress * 100} aria-label={`Progreso de ${file.name}`} />
              <span className={cn("text-xs", error ? "text-destructive" : "text-muted-foreground")}>
                {error ?? { pending: session.offsetUrl || session.uploaded ? "Reanudación disponible" : "En cola", running: progress === 1 ? "Registrando…" : `${Math.round(progress * 100)} %`, done: "Registrado", failed: "Pendiente", invalid: "Archivo rechazado" }[status]}
              </span>
              {(status === "pending" || status === "failed" || status === "invalid") && (
                <Button type="button" className="self-end" size="sm" variant="ghost" disabled={busy}
                  aria-label={`Quitar ${file.name} de la cola`} onClick={() => {
                    added.current.delete(id);
                    setQueue((current) => current.filter((item) => item.id !== id));
                  }}>Quitar</Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex justify-end gap-2">
        {busy ? <Button type="button" variant="outline" onClick={() => controller.current?.abort()}>Pausar</Button> :
          <Button type="button" onClick={() => void run()} disabled={!queue.some((item) => item.status !== "invalid")}>
            {saveOnly ? "Guardar lote" : queue.some(({ status, session }) =>
              status === "failed" || (status === "pending" && (session.offsetUrl || session.uploaded))) ? "Reanudar" : "Subir archivos"}
          </Button>}
      </div>
    </div>
  );
}
