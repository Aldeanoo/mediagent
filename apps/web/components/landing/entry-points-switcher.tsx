"use client";

import * as React from "react";
import { Check, Copy, FolderGit2, MonitorSmartphone, PanelRight } from "lucide-react";
import { cn } from "@/lib/utils";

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
    tag: "Sin perfil técnico",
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
    tag: "Local, sin red",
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
  const [copied, setCopied] = React.useState(false);
  const active = ENTRIES.find((e) => e.id === selectedId) ?? ENTRIES[0]!;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(active.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="grid gap-8 lg:grid-cols-12 lg:items-start">
      {/* Left: hairline architectural index (NOT cloned icon cards) */}
      <div
        role="tablist"
        aria-label="Tres formas de usar Marketing OS"
        className="divide-y divide-border border-y border-border lg:col-span-5"
      >
        {ENTRIES.map((entry, idx) => {
          const Icon = entry.icon;
          const isSelected = entry.id === active.id;
          return (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => {
                setSelectedId(entry.id);
                setCopied(false);
              }}
              className={cn(
                "group relative flex w-full items-start gap-4 py-5 text-left transition-colors cursor-pointer",
                isSelected ? "text-ink" : "text-ink-muted hover:text-ink"
              )}
            >
              {/* Active left terracotta indicator */}
              <span
                aria-hidden="true"
                className={cn(
                  "mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border transition-colors",
                  isSelected
                    ? "border-accent bg-accent text-white"
                    : "border-border bg-panel text-ink-muted group-hover:border-border-strong group-hover:text-ink"
                )}
              >
                <Icon className="h-4 w-4" />
              </span>

              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-display text-lg font-semibold leading-snug text-ink">
                    {entry.title}
                  </span>
                  <span className="font-mono text-[11px] text-ink-subtle">
                    0{idx + 1} · {entry.tag}
                  </span>
                </div>
                <p className="text-sm leading-relaxed text-ink-muted">{entry.summary}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Right: crisp dark code / protocol surface */}
      <div className="lg:col-span-7">
        <div className="overflow-hidden rounded-[var(--radius-lg)] border border-code-border bg-code text-[#F3EDE3] shadow-panel">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-code-border bg-code-elevated px-4 py-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="truncate font-mono text-xs text-[#F3EDE3]">
                {active.filename}
              </span>
              <span className="hidden sm:inline font-mono text-[11px] text-[#A99E92]">
                · {active.secondaryLabel}
              </span>
            </div>

            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex h-7 items-center gap-1.5 rounded-[var(--radius-sm)] border border-code-border bg-code px-2.5 text-xs font-medium text-[#E5DDD2] transition-colors hover:border-[#53493F] hover:text-white cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#7FD3A8]" />
                  <span>Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copiar</span>
                </>
              )}
            </button>
          </div>

          <pre className="overflow-x-auto p-4 sm:p-5 font-mono text-xs leading-6 text-[#EFE9DF] sm:text-[13px]">
            <code>{active.code}</code>
          </pre>

          <div className="border-t border-code-border bg-code-elevated/70 px-4 py-3 text-xs leading-relaxed text-[#C2B7AA]">
            {active.footnote}
          </div>
        </div>
      </div>
    </div>
  );
}
