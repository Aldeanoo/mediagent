"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronDown, Clapperboard, FolderOpen, Upload } from "lucide-react";
import { PathBatch, type Campaign, type ContentItem, type Job } from "@mos/schemas";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { BrowserIntake } from "./browser-intake.tsx";
import { CreatePiece } from "./create-piece.tsx";
import { PathIntake } from "./path-intake.tsx";

type View = "upload" | "piece" | "batch" | "created";
type Tab = "browser" | "device";

export function readIntakeBatch(job: Job) {
  if (job.status !== "completed" || !(job.type === "intake_batch" || (job.type === "import_path" && job.input.phase === "import"))) return;
  const result = PathBatch.safeParse(job.result);
  if (result.success) return result.data;
}

function BatchCard({ batch, onCreate }: { batch: PathBatch; onCreate(): void }) {
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="break-all">{batch.label}</CardTitle>
          {api.isMock && <Badge variant="outline">Ejemplo</Badge>}
        </div>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {batch.assetIds.length} {batch.assetIds.length === 1 ? "archivo en el inventario" : "archivos en el inventario"}
          {batch.skipped > 0 && ` · ${batch.skipped} sin indexar`}
          {batch.warnings > 0 && ` · ${batch.warnings} derivados pendientes`}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={onCreate}>Crear pieza con este material</Button>
      </CardContent>
    </Card>
  );
}

export function IntakeActions({ businessId, jobs, display, renderTrigger, onChange, onCreated, onCampaignCreated }: {
  businessId: string; jobs: Job[]; display?: "trigger" | "dashboard";
  renderTrigger?(trigger: React.ReactNode): React.ReactNode;
  onChange(): void; onCreated?(content: ContentItem): void; onCampaignCreated?(campaign: Campaign): void;
}) {
  const [view, setView] = React.useState<View>();
  const [tab, setTab] = React.useState<Tab>("browser");
  const [busy, setBusy] = React.useState(false);
  const [batch, setBatch] = React.useState<PathBatch>();
  const [selected, setSelected] = React.useState<string[]>([]);
  const [content, setContent] = React.useState<ContentItem>();
  const trigger = React.useRef<HTMLButtonElement>(null);
  const opening = React.useRef(false);

  function show(next: View, nextTab?: Tab, ids: string[] = []) {
    opening.current = true;
    if (nextTab) setTab(nextTab);
    setSelected(ids);
    setView(next);
  }
  function complete(job: Job) {
    const parsed = readIntakeBatch(job);
    if (parsed) { setBatch(parsed); setView("batch"); }
    onChange();
  }
  function created(item: ContentItem) {
    setContent(item);
    setView("created");
    onCreated?.(item);
    onChange();
  }

  const isUpload = view === "upload";
  const recent = display === "dashboard" ? jobs.flatMap((job) => {
    const result = readIntakeBatch(job);
    return result ? [{ id: job.id, at: job.finishedAt ?? job.updatedAt, batch: result }] : [];
  }).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5) : [];
  const action = (
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button type="button" ref={trigger}>
            <Upload aria-hidden="true" data-icon="inline-start" /> Subir contenido
            <ChevronDown aria-hidden="true" data-icon="inline-end" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onCloseAutoFocus={(event) => {
          if (opening.current) { event.preventDefault(); opening.current = false; }
        }}>
          <DropdownMenuGroup>
            <DropdownMenuItem onSelect={() => show("upload", "browser")}><Upload aria-hidden="true" />Subir archivos</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => show("upload", "device")}><FolderOpen aria-hidden="true" />Usar carpeta del dispositivo</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => show("piece")}><Clapperboard aria-hidden="true" />Crear pieza</DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
  );
  return (
    <>
      {renderTrigger ? renderTrigger(action) : action}
      {recent.length > 0 && (
        <section className="flex flex-col gap-3" aria-label="Lotes recientes">
          <h2 className="text-lg font-semibold">Lotes recientes</h2>
          {recent.map((item) => <BatchCard key={item.id} batch={item.batch} onCreate={() => show("piece", undefined, item.batch.assetIds)} />)}
        </section>
      )}
      <Dialog open={!!view} onOpenChange={(open) => { if (!open && !busy) setView(undefined); }}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-4 sm:max-w-2xl sm:p-6"
          showCloseButton={!busy} onCloseAutoFocus={(event) => { event.preventDefault(); trigger.current?.focus(); }}>
          <DialogHeader className="pr-8 text-left">
            <DialogTitle className="text-xl">{isUpload ? "Subir contenido" : view === "batch" ? "Lote incorporado" : view === "created" ? "Pieza en cola" : "Crear pieza"}</DialogTitle>
            <DialogDescription>
              {isUpload ? "Añade material al inventario desde el navegador o desde un equipo vinculado."
                : view === "piece" ? "Elige la campaña y los medios para preparar la primera vista previa."
                  : view === "created" ? "La pieza ya está en su campaña. Puedes abrir la ficha y seguir el trabajo."
                    : "El inventario ya incluye los archivos registrados."}
            </DialogDescription>
            {api.isMock && <Badge variant="outline" className="self-start">Ejemplo</Badge>}
          </DialogHeader>
          {isUpload && (
            <Tabs value={tab} onValueChange={(next) => setTab(next as Tab)}>
              <TabsList className="grid min-h-12 w-full grid-cols-2 gap-1 p-1">
                <TabsTrigger value="browser" className="min-h-10 whitespace-normal text-center">Desde este navegador</TabsTrigger>
                <TabsTrigger value="device" className="min-h-10 whitespace-normal text-center">Desde una ruta del equipo vinculado</TabsTrigger>
              </TabsList>
              <TabsContent forceMount value="browser" className="data-[state=inactive]:hidden">
                <BrowserIntake businessId={businessId} onBatch={complete} onBusy={setBusy} />
              </TabsContent>
              <TabsContent forceMount value="device" className="data-[state=inactive]:hidden">
                <PathIntake businessId={businessId} active={tab === "device"} onBatch={complete} onQueued={onChange} />
              </TabsContent>
            </Tabs>
          )}
          {view === "batch" && batch && <BatchCard batch={batch} onCreate={() => show("piece", undefined, batch.assetIds)} />}
          {view === "piece" && <CreatePiece businessId={businessId} assetIds={selected} onCreated={created} onCampaignCreated={onCampaignCreated} />}
          {view === "created" && content && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <strong className="min-w-0 break-all">{content.title}</strong>
              <Button asChild><Link href={`/app/studio/${content.id}`}>Ver ficha de la pieza</Link></Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
