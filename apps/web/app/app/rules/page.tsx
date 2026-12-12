"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowUpRight,
  BookMarked,
  ClipboardCheck,
  ClipboardList,
  ImagePlus,
  ListChecks,
  Palette,
  Plus,
  Repeat,
  Type,
  Video,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { RuleAttachmentKind, StyleRule } from "@mos/schemas";
import { PageBody } from "@/components/workspace/page-layout";
import {
  PageSubnav,
  PageSubview,
  usePageTabs,
  type PageTabList,
} from "@/components/workspace/page-subnav";
import { useWorkspace } from "@/components/providers/workspace-provider";
import {
  ATTACHMENT_KIND_META,
  RuleAttachmentDropzone,
  RuleAttachmentsPanel,
  uploadValidatedAttachment,
  validateImageFile,
  type StagedAttachment,
} from "@/components/rules/rule-attachments";
import {
  EmptyStateCard,
  LoadingSkeleton,
  PageHeader,
  ToneBadge,
} from "@/components/studio/ui-primitives";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api, ApiClientError } from "@/lib/api";
import { summarizeStyleProfile } from "@/lib/style-reference-helpers";
import { cn, formatDateShort, RULE_SCOPE_LABELS } from "@/lib/utils";

const SCOPE_OPTIONS: Array<{ value: StyleRule["scope"]; label: string }> = [
  { value: "all", label: "Todo el contenido" },
  { value: "video", label: "Vídeo y reels" },
  { value: "photo", label: "Fotografía" },
  { value: "copy", label: "Textos y subtítulos" },
  { value: "web", label: "Sitio web" },
];

const RULE_TABS = [
  { id: "all", label: "Todas", icon: ListChecks },
  { id: "onboarding", label: "Configuración inicial", icon: ClipboardCheck },
  { id: "learned", label: "Aprendidas", icon: Repeat },
  { id: "video", label: "Vídeo", icon: Video },
  { id: "copy", label: "Textos", icon: Type },
] as const satisfies PageTabList<string>;

type RuleTab = (typeof RULE_TABS)[number]["id"];

function isInRuleTab(rule: StyleRule, tab: RuleTab) {
  switch (tab) {
    case "all":
      return true;
    case "onboarding":
      return rule.source.kind === "onboarding";
    case "learned":
      return rule.source.kind === "correction";
    case "video":
    case "copy":
      return rule.scope === tab;
  }
}

/** `/app/rules?new=1` opens the "Nueva regla" form (used by the global search). */
const NEW_RULE_PARAM = "new";
const LEGACY_NEW_RULE_HASH = "#new-rule-text";

function RulesPageInner() {
  const { activeBusinessId, activeBundle, loading, isMock, refreshAll } = useWorkspace();
  const searchParams = useSearchParams();
  const highlightedRuleId = searchParams.get("rule");
  const nav = usePageTabs(RULE_TABS);

  const [formOpen, setFormOpen] = React.useState(false);
  const newRuleButton = React.useRef<HTMLButtonElement>(null);
  const [newText, setNewText] = React.useState("");
  const [newScope, setNewScope] = React.useState<StyleRule["scope"]>("video");
  const [showNewAttachments, setShowNewAttachments] = React.useState(false);
  const [stagedKind, setStagedKind] = React.useState<RuleAttachmentKind>("do");
  const [stagedCaption, setStagedCaption] = React.useState("");
  const [stagedAttachments, setStagedAttachments] = React.useState<StagedAttachment[]>([]);
  const [stageError, setStageError] = React.useState<string | null>(null);

  const [saving, setSaving] = React.useState(false);
  const [togglingId, setTogglingId] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [listError, setListError] = React.useState<string | null>(null);

  // A `?new=1` link keeps the form open until it closes, which leaves the plain page URL behind.
  const formShown = formOpen || searchParams.get(NEW_RULE_PARAM) === "1";
  const setFormShown = (next: boolean) => {
    setFormOpen(next);
    if (next) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has(NEW_RULE_PARAM)) return;
    url.searchParams.delete(NEW_RULE_PARAM);
    window.history.replaceState(null, "", url);
  };

  React.useEffect(() => {
    const openLegacyRuleForm = () => {
      if (window.location.hash !== LEGACY_NEW_RULE_HASH) return;
      const url = new URL(window.location.href);
      url.hash = "";
      url.searchParams.set(NEW_RULE_PARAM, "1");
      window.history.replaceState(null, "", url);
    };
    openLegacyRuleForm();
    window.addEventListener("hashchange", openLegacyRuleForm);
    return () => window.removeEventListener("hashchange", openLegacyRuleForm);
  }, []);

  React.useEffect(() => {
    if (!highlightedRuleId) return;
    const el = document.getElementById(`rule-row-${highlightedRuleId}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlightedRuleId]);

  if (!activeBusinessId || !activeBundle) {
    return loading ? (
      <LoadingSkeleton rows={3} />
    ) : (
      <EmptyStateCard
        icon={BookMarked}
        title="Sin negocio seleccionado"
        description="Selecciona un negocio para consultar y editar sus reglas editoriales."
      />
    );
  }

  const rules = activeBundle.preferences.rules;
  const businessStyles = activeBundle.preferences.styles ?? [];
  const activeCount = rules.filter((r) => r.active).length;
  const tabCounts = Object.fromEntries(
    RULE_TABS.map(({ id }) => [id, rules.filter((r) => isInRuleTab(r, id)).length]),
  ) as Record<RuleTab, number>;
  const filteredRules = rules.filter((r) => isInRuleTab(r, nav.active));

  const handleStageFiles = async (files: File[]) => {
    setStageError(null);
    try {
      const next: StagedAttachment[] = [];
      for (const file of files) {
        const validated = await validateImageFile(file);
        next.push({
          tempId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          validated,
          kind: stagedKind,
          caption: stagedCaption.trim(),
        });
      }
      setStagedAttachments((prev) => [...prev, ...next].slice(0, 20));
      setStagedCaption("");
    } catch (err) {
      setStageError(err instanceof Error ? err.message : "No se pudo añadir la imagen.");
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmed = newText.trim();
    if (trimmed.length < 3) {
      setFormError("Escribe una regla clara de al menos 3 caracteres.");
      return;
    }

    setSaving(true);
    try {
      const created = await api.addRule(activeBusinessId, {
        text: trimmed,
        scope: newScope,
        active: true,
        expectedVersion: activeBundle.preferences.version,
      });

      for (const staged of stagedAttachments) {
        await uploadValidatedAttachment(activeBusinessId, created.id, staged.validated, {
          kind: staged.kind,
          caption: staged.caption || undefined,
          isMock,
        });
      }

      setNewText("");
      setStagedAttachments([]);
      setShowNewAttachments(false);
      setFormShown(false);
      toast.success(
        stagedAttachments.length > 0
          ? `Regla añadida con ${stagedAttachments.length} ${stagedAttachments.length === 1 ? "imagen" : "imágenes"}`
          : "Regla añadida a la memoria editorial"
      );
      await refreshAll();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "No se pudo guardar la regla.");
      if (err instanceof ApiClientError && err.isVersionConflict) await refreshAll();
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRule = async (rule: StyleRule, nextActive: boolean) => {
    setListError(null);
    setTogglingId(rule.id);
    try {
      await api.setRuleActive(
        activeBusinessId,
        rule.id,
        nextActive,
        activeBundle.preferences.version
      );
      toast.success(nextActive ? "Regla activada" : "Regla pausada");
      await refreshAll();
    } catch (err) {
      setListError(
        err instanceof Error
          ? err.message
          : "No se pudo actualizar el estado de la regla."
      );
      if (err instanceof ApiClientError && err.isVersionConflict) await refreshAll();
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <PageBody className="workspace-view-enter">
      <PageSubnav nav={nav} label="Secciones de reglas" counts={tabCounts} />

      <PageHeader
        icon={ClipboardList}
        title="Reglas del negocio"
        description="Criterios e imágenes de referencia que el agente aplica al planificar cada pieza y comprueba antes de enviarte una vista previa."
        badge={
          <ToneBadge tone="neutral" className="font-mono text-[11px] tabular-nums">
            {activeCount}/{rules.length} activas
          </ToneBadge>
        }
        actions={
          <Button ref={newRuleButton} type="button" size="sm" onClick={() => setFormShown(true)}>
            <Plus aria-hidden="true" data-icon="inline-start" />
            Nueva regla
          </Button>
        }
      />

      {/* Add manual rule */}
      <Dialog
        open={formShown}
        onOpenChange={(open) => {
          if (!open && saving) return;
          setFormShown(open);
        }}
      >
        <DialogContent
          className="max-h-[90dvh] overflow-y-auto overscroll-contain sm:max-w-xl"
          onCloseAutoFocus={(event) => {
            if (!newRuleButton.current) return;
            event.preventDefault();
            newRuleButton.current.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>Añadir regla manual</DialogTitle>
            <DialogDescription>
              Anota cualquier criterio editorial, de ritmo o de marca y adjunta referencias visuales («así sí» / «así no»).
            </DialogDescription>
          </DialogHeader>

          {formError ? (
            <Alert variant="destructive" className="border-destructive/30 bg-destructive-soft py-2.5">
              <AlertCircle aria-hidden="true" />
              <AlertDescription className="text-xs text-destructive">
                {formError}
              </AlertDescription>
            </Alert>
          ) : null}

          <form onSubmit={handleAddRule} className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-rule-text">Indicación</Label>
              <Input
                id="new-rule-text"
                name="ruleText"
                autoComplete="off"
                placeholder="Ej. Abrir los reels de horno con el plano de la pala entrando al fuego…"
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
                disabled={saving}
                className="h-9"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-rule-scope">Aplica a</Label>
              <Select
                value={newScope}
                onValueChange={(v) => setNewScope(v as StyleRule["scope"])}
                disabled={saving}
              >
                <SelectTrigger id="new-rule-scope" className="h-9 w-full">
                  <SelectValue placeholder="Selecciona ámbito" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {SCOPE_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col items-start gap-2.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowNewAttachments((prev) => !prev)}
                aria-expanded={showNewAttachments}
                className="h-8 text-xs"
              >
                <ImagePlus aria-hidden="true" data-icon="inline-start" />
                {stagedAttachments.length > 0
                  ? `Imágenes (${stagedAttachments.length})`
                  : showNewAttachments
                    ? "Ocultar imágenes"
                    : "Adjuntar referencia"}
              </Button>

              {showNewAttachments ? (
                <div className="flex w-full min-w-0 flex-col gap-2.5">
                  <RuleAttachmentDropzone
                    inputId="new-rule-attachments"
                    kind={stagedKind}
                    onKindChange={setStagedKind}
                    caption={stagedCaption}
                    onCaptionChange={setStagedCaption}
                    onFilesSelected={(files) => void handleStageFiles(files)}
                    busy={saving}
                    error={stageError}
                    compact
                  />
                  {stagedAttachments.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {stagedAttachments.map((item) => (
                        <div
                          key={item.tempId}
                          className="relative flex w-32 flex-col overflow-hidden rounded-lg border border-border bg-card"
                        >
                          <div className="relative aspect-[4/3] w-full bg-muted">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={item.validated.previewDataUrl}
                              alt={item.caption || item.validated.file.name}
                              width={item.validated.width ?? 128}
                              height={item.validated.height ?? 96}
                              className="size-full object-cover"
                            />
                            <span className="absolute left-1.5 top-1.5">
                              <ToneBadge
                                tone={ATTACHMENT_KIND_META[item.kind].tone}
                                className="px-1.5 py-0 text-[10px]"
                              >
                                {ATTACHMENT_KIND_META[item.kind].label}
                              </ToneBadge>
                            </span>
                            <button
                              type="button"
                              aria-label={`Quitar imagen ${item.validated.file.name}`}
                              onClick={() =>
                                setStagedAttachments((prev) =>
                                  prev.filter((s) => s.tempId !== item.tempId)
                                )
                              }
                              className="absolute right-1 top-1 flex size-6 items-center justify-center rounded-full bg-foreground/80 text-background hover:bg-foreground cursor-pointer"
                            >
                              <X aria-hidden="true" className="size-3.5" />
                            </button>
                          </div>
                          <span className="truncate px-2 py-1 text-[11px] text-muted-foreground">
                            {item.caption || item.validated.file.name}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline" disabled={saving}>
                  Cancelar
                </Button>
              </DialogClose>
              <Button type="submit" disabled={saving}>
                <Plus aria-hidden="true" data-icon="inline-start" />
                {saving ? "Guardando…" : "Añadir"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Business Styles summary strip (link to Estudio > Estilos) */}
      <Card className="py-3.5 px-4 gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Palette aria-hidden="true" className="size-4 text-primary shrink-0" />
            <h2 className="font-sans text-sm font-semibold text-foreground">
              Estilos del negocio
            </h2>
            <ToneBadge tone="neutral" className="font-mono text-[11px] tabular-nums">
              {businessStyles.length}
            </ToneBadge>
          </div>
          <Button variant="outline" size="sm" className="h-8 text-xs" asChild>
            <Link href="/app/studio?tab=styles">
              Gestionar en Estudio › Estilos
              <ArrowUpRight aria-hidden="true" data-icon="inline-end" />
            </Link>
          </Button>
        </div>
        {businessStyles.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {businessStyles.map((style) => (
              <Link
                key={style.id}
                href="/app/studio?tab=styles"
                className="inline-flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/25 px-3 py-1.5 text-xs transition-colors hover:border-primary/40 hover:bg-card"
              >
                <span className="font-medium text-foreground">{style.name}</span>
                <span className="text-muted-foreground">
                  {summarizeStyleProfile(style.profile)}
                </span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground leading-relaxed">
            Guarda referencias de vídeo como estilos reutilizables desde Estudio › Estilos. Las reglas activas de esta página siempre tienen prioridad.
          </p>
        )}
      </Card>

      {/* Rules Table */}
      <PageSubview key={nav.active} nav={nav} id={nav.active} className="workspace-view-enter flex flex-col gap-4">
        {listError ? (
          <Alert variant="destructive" className="border-destructive/30 bg-destructive-soft py-2.5">
            <AlertCircle aria-hidden="true" />
            <AlertDescription className="text-xs text-destructive">
              {listError}
            </AlertDescription>
          </Alert>
        ) : null}

        {filteredRules.length === 0 ? (
          <EmptyStateCard
            icon={BookMarked}
            title="Sin reglas en esta vista"
            description="Añade una regla con «Nueva regla» o guarda una automáticamente al describir los cambios de otra versión."
          />
        ) : (
          <Card className="overflow-hidden py-0 gap-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Regla, origen y referencias</TableHead>
                  <TableHead className="hidden lg:table-cell">Ámbito</TableHead>
                  <TableHead className="hidden xl:table-cell">Fecha</TableHead>
                  <TableHead className="pr-4 text-right">Estado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRules.map((rule) => {
                  const isLearned = rule.source.kind === "correction";
                  const isHighlighted = highlightedRuleId === rule.id;
                  return (
                    <TableRow
                      key={rule.id}
                      id={`rule-row-${rule.id}`}
                      className={cn(
                        !rule.active && "opacity-65 bg-muted/40",
                        rule.active && isLearned && "bg-primary-soft/35",
                        isHighlighted && "ring-2 ring-inset ring-primary/50"
                      )}
                    >
                      <TableCell className="pl-4 py-3.5 whitespace-normal">
                        <div className="flex flex-col gap-2 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {isLearned ? (
                              <ToneBadge tone="primary">
                                <Repeat aria-hidden="true" className="size-3" />
                                Aprendida de corrección
                              </ToneBadge>
                            ) : rule.source.kind === "onboarding" ? (
                              <ToneBadge tone="neutral">Configuración inicial</ToneBadge>
                            ) : (
                              <ToneBadge tone="neutral">Manual</ToneBadge>
                            )}
                            <span className="lg:hidden">
                              <ToneBadge tone="neutral">
                                {RULE_SCOPE_LABELS[rule.scope] ?? rule.scope}
                              </ToneBadge>
                            </span>
                            {(rule.attachments?.length ?? 0) > 0 ? (
                              <ToneBadge tone="neutral" className="font-mono text-[11px] tabular-nums">
                                {rule.attachments.length}{" "}
                                {rule.attachments.length === 1 ? "imagen" : "imágenes"}
                              </ToneBadge>
                            ) : null}
                          </div>

                          <p className="text-sm font-medium text-foreground leading-relaxed text-pretty">
                            {rule.text}
                          </p>

                          {rule.source.kind === "correction" ? (
                            <div className="rounded-md border border-border bg-background px-3 py-2 text-xs text-muted-foreground flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                              <p className="leading-relaxed">
                                <span className="font-medium text-foreground">Corrección:</span> «
                                {rule.source.feedback}»
                              </p>
                              <Link
                                href={`/app/studio/${rule.source.contentId}?rev=${rule.source.revisionId}`}
                                className="inline-flex items-center gap-1 font-medium text-primary hover:underline underline-offset-4 shrink-0"
                              >
                                Ver revisión de origen
                                <ArrowUpRight aria-hidden="true" className="size-3.5" />
                              </Link>
                            </div>
                          ) : null}

                          <RuleAttachmentsPanel
                            businessId={activeBusinessId}
                            rule={rule}
                            preferencesVersion={activeBundle.preferences.version}
                            isMock={isMock}
                            onMutated={refreshAll}
                          />
                        </div>
                      </TableCell>
                      <TableCell className="hidden lg:table-cell align-top pt-4">
                        <ToneBadge tone="neutral">
                          {RULE_SCOPE_LABELS[rule.scope] ?? rule.scope}
                        </ToneBadge>
                      </TableCell>
                      <TableCell className="hidden xl:table-cell align-top pt-4 font-mono text-[11px] text-muted-foreground tabular-nums">
                        {formatDateShort(rule.createdAt)}
                      </TableCell>
                      <TableCell className="pr-4 align-top pt-4 text-right">
                        <div className="inline-flex items-center justify-end gap-2.5">
                          <span className="hidden lg:inline text-xs font-medium text-muted-foreground">
                            {rule.active ? "Activa" : "Pausada"}
                          </span>
                          <Switch
                            checked={rule.active}
                            disabled={togglingId === rule.id}
                            aria-label={`Activar o desactivar regla: ${rule.text}`}
                            onCheckedChange={(checked) => void handleToggleRule(rule, checked)}
                          />
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>
        )}
      </PageSubview>
    </PageBody>
  );
}

export default function RulesPage() {
  return (
    <React.Suspense fallback={<LoadingSkeleton rows={3} />}>
      <RulesPageInner />
    </React.Suspense>
  );
}
