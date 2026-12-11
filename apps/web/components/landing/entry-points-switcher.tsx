"use client";

import * as React from "react";
import { Check, Copy, FolderGit2, MonitorSmartphone, PanelRight } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type EntryId = "mcp" | "web" | "deska";

interface EntryItem {
  id: EntryId;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  tag: string;
  summary: string;
  filename: string;
  secondaryLabel: string;
  code: string;
  footnote: string;
}

const ENTRIES: EntryItem[] = [
  {
    id: "mcp",
    icon: FolderGit2,
    title: "Tu repositorio con tu agente",
    tag: "MCP + CLI",
    summary:
      "Conecta Claude Code, Codex o cualquier cliente MCP sobre tu carpeta local. El agente invoca herramientas tipadas del núcleo y el worker renderiza desde tus 4K.",
    filename: ".mcp.json · CLI local",
    secondaryLabel: "stdio + worker",
    code: `{
  "mcpServers": {
    "marketing-os": {
      "command": "pnpm",
      "args": ["--silent", "--filter", "@mos/mcp", "start"]
    }
  }
}

# Vincular tu estación local con tu cuenta web
marketing-os link --code XXXXXXXX
pnpm --filter @mos/worker start`,
    footnote:
      "Los archivos originales nunca se copian ni se modifican; todo lo derivado vive en workspaces/<slug>/.",
  },
  {
    id: "web",
    icon: MonitorSmartphone,
    title: "Web App en móvil o escritorio",
    tag: "Navegador",
    summary:
      "Revisa previews 720p desde la barra del local, aprueba o pide cambios en español natural, activa o desactiva reglas y consulta el calendario sin tocar la terminal.",
    filename: "POST /v1/contents/:id/revisions/:n/request-changes",
    secondaryLabel: "Contratos @mos/schemas",
    code: `{
  "expectedVersion": 9,
  "feedback": "El gancho es lento, empieza con la pizza entrando al horno.",
  "learnRule": true,
  "ruleText": "Abrir con la pizza entrando al horno en los primeros 3 s."
}

// Respuesta de la API: misma revisión e ID en web y disco
// -> revision: rev_01M9HVV1XZ5C5E9VS64DR28MPS (v2)
// -> rule:     rul_01M9HVV1WWDJ16CQW2SEX4CN5S`,
    footnote:
      "Los archivos locales no subidos muestran «Solo local»; las previews subidas se sirven con URL firmada temporal.",
  },
  {
    id: "deska",
    icon: PanelRight,
    title: "Community Panel en Deska",
    tag: "Local sin red",
    summary:
      "Previsualiza las piezas y su storyboard al lado de tu agente de escritorio. El panel no usa red: tus decisiones se encolan y el agente las aplica vía MCP.",
    filename: "Panel Actions · apps/deska-panel",
    secondaryLabel: "Permiso agent",
    code: `# 1. El agente empuja el estado actual y copia la preview local
panel_action("push_snapshot", {
  businessId: "biz_01M9HQREN1GJXM6N4VYRP7N9XB",
  contentId:  "cnt_01M9HVSFDJ713KNY193AW061VN",
  videoFile:  "media/cnt_01M9HVSFDJ-rev2.mp4"
})

# 2. Al aprobar o pedir cambios, el agente recoge la cola
panel_action("get_pending_decisions")
# -> ejecuta approve_revision / request_changes en @mos/core`,
    footnote:
      "Mismo historial, misma versión optimista y mismos identificadores que en la Web App y tu disco.",
  },
];

export function EntryPointsSwitcher() {
  const [selectedId, setSelectedId] = React.useState<EntryId>("mcp");
  const [copiedId, setCopiedId] = React.useState<EntryId | null>(null);

  const handleCopy = async (entry: EntryItem) => {
    try {
      await navigator.clipboard.writeText(entry.code);
      setCopiedId(entry.id);
      toast.success("Bloque copiado al portapapeles");
      window.setTimeout(() => {
        setCopiedId((current) => (current === entry.id ? null : current));
      }, 1800);
    } catch {
      toast.error("No se pudo copiar el bloque");
    }
  };

  return (
    <Tabs
      value={selectedId}
      onValueChange={(value) => {
        setSelectedId(value as EntryId);
        setCopiedId(null);
      }}
      orientation="vertical"
      className="grid min-w-0 gap-8 lg:grid-cols-12 lg:items-start"
    >
      {/* Left: hairline architectural index built on Radix TabsList */}
      <TabsList
        aria-label="Tres formas de usar Marketing OS"
        variant="line"
        className="flex h-auto w-full min-w-0 flex-col gap-0 divide-y divide-border border-y border-border bg-transparent p-0 lg:col-span-5"
      >
        {ENTRIES.map((entry, idx) => {
          const Icon = entry.icon;
          const isSelected = entry.id === selectedId;
          return (
            <TabsTrigger
              key={entry.id}
              value={entry.id}
              className={cn(
                "group relative flex h-auto w-full flex-row items-start justify-start gap-4 rounded-none border-0 px-0 py-5 text-left whitespace-normal shadow-none after:hidden data-[state=active]:bg-transparent data-[state=active]:shadow-none",
                isSelected ? "text-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border transition-[background-color,border-color,color] duration-150 ease-[var(--ease-out)]",
                  isSelected
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground group-hover:border-border-strong group-hover:text-foreground"
                )}
              >
                <Icon className="size-4" />
              </span>

              <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="font-sans text-base font-semibold leading-snug text-foreground">
                    {entry.title}
                  </span>
                  <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                    0{idx + 1} · {entry.tag}
                  </span>
                </span>
                <span className="text-sm font-normal leading-relaxed text-muted-foreground">
                  {entry.summary}
                </span>
              </span>
            </TabsTrigger>
          );
        })}
      </TabsList>

      {/* Right: crisp obsidian code / protocol surface */}
      <div className="min-w-0 lg:col-span-7">
        {ENTRIES.map((entry) => {
          const isCopied = copiedId === entry.id;
          return (
            <TabsContent key={entry.id} value={entry.id} className="mt-0">
              <div className="overflow-hidden rounded-xl border border-code-border bg-code text-primary-foreground shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-code-border bg-code-elevated px-4 py-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <span translate="no" className="truncate font-mono text-xs text-primary-foreground">
                      {entry.filename}
                    </span>
                    <span translate="no" className="hidden font-mono text-xs text-[#B6ABA0] sm:inline">
                      · {entry.secondaryLabel}
                    </span>
                  </div>

                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => void handleCopy(entry)}
                    className="border border-code-border bg-code text-[#EAE2D6] hover:border-[#574E45] hover:bg-code-elevated hover:text-primary-foreground"
                  >
                    {isCopied ? (
                      <>
                        <Check data-icon="inline-start" aria-hidden="true" className="text-[#9FD38B]" />
                        <span>Copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy data-icon="inline-start" aria-hidden="true" />
                        <span>Copiar</span>
                      </>
                    )}
                  </Button>
                </div>

                <pre
                  translate="no"
                  className="overflow-x-auto p-4 font-mono text-xs leading-6 text-[#F2ECE3] sm:p-5 sm:text-[13px]"
                >
                  <code>{entry.code}</code>
                </pre>

                <div className="border-t border-code-border bg-code-elevated/75 px-4 py-3 text-xs leading-relaxed text-[#C7BDB1]">
                  {entry.footnote}
                </div>
              </div>
            </TabsContent>
          );
        })}
      </div>
    </Tabs>
  );
}
