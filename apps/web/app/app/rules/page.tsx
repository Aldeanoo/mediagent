"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, ArrowUpRight, BookMarked, Plus, Repeat } from "lucide-react";
import { toast } from "sonner";
import type { StyleRule } from "@mos/schemas";
import { useWorkspace } from "@/components/providers/workspace-provider";
import {
  EmptyStateCard,
  LoadingSkeleton,
  PageHeader,
  ToneBadge,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, ApiClientError } from "@/lib/api";
import { cn, formatDateShort, RULE_SCOPE_LABELS } from "@/lib/utils";

const SCOPE_OPTIONS: Array<{ value: StyleRule["scope"]; label: string }> = [
  { value: "all", label: "Todo el contenido" },
  { value: "video", label: "Vídeo y reels" },
  { value: "photo", label: "Fotografía" },
  { value: "copy", label: "Textos y subtítulos" },
  { value: "web", label: "Sitio web" },
];

export default function RulesPage() {
  const { activeBusinessId, activeBundle, loading, refreshAll } = useWorkspace();
  const [scopeFilter, setScopeFilter] = React.useState<string>("all_filter");
  const [newText, setNewText] = React.useState("");
  const [newScope, setNewScope] = React.useState<StyleRule["scope"]>("video");
  const [saving, setSaving] = React.useState(false);
  const [togglingId, setTogglingId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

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
  const activeCount = rules.filter((r) => r.active).length;
  const learnedCount = rules.filter((r) => r.source.kind === "correction").length;
  const onboardingCount = rules.filter((r) => r.source.kind === "onboarding").length;
  const videoCount = rules.filter((r) => r.scope === "video").length;
  const copyCount = rules.filter((r) => r.scope === "copy").length;

  const filteredRules =
    scopeFilter === "all_filter"
      ? rules
      : scopeFilter === "learned"
        ? rules.filter((r) => r.source.kind === "correction")
        : scopeFilter === "onboarding"
          ? rules.filter((r) => r.source.kind === "onboarding")
          : rules.filter((r) => r.scope === scopeFilter);

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = newText.trim();
    if (trimmed.length < 3) {
      setError("Escribe una regla clara de al menos 3 caracteres.");
      return;
    }

    setSaving(true);
    try {
      await api.addRule(activeBusinessId, {
        text: trimmed,
        scope: newScope,
        active: true,
        expectedVersion: activeBundle.preferences.version,
      });
      setNewText("");
      toast.success("Regla añadida a la memoria editorial");
      await refreshAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar la regla.");
      if (err instanceof ApiClientError && err.isVersionConflict) await refreshAll();
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRule = async (rule: StyleRule, nextActive: boolean) => {
    setError(null);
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
      setError(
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
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Reglas del negocio"
        description="Criterios que el agente aplica al planificar cada pieza y comprueba antes de enviarte una vista previa."
        badge={
          <ToneBadge tone="neutral" className="font-mono text-[11px] tabular-nums">
            {activeCount}/{rules.length} activas
          </ToneBadge>
        }
      />

      {/* Add manual rule */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle as="h2" className="font-sans text-sm font-semibold">
            Añadir regla manual
          </CardTitle>
          <CardDescription className="text-xs">
            Anota cualquier criterio editorial, de ritmo o de marca que el estudio deba respetar siempre.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {error ? (
            <Alert variant="destructive" className="border-destructive/30 bg-destructive/5 py-2.5">
              <AlertCircle aria-hidden="true" />
              <AlertDescription className="text-xs text-destructive">
                {error}
              </AlertDescription>
            </Alert>
          ) : null}

          <form onSubmit={handleAddRule} className="grid gap-3 lg:grid-cols-12 items-end">
            <div className="lg:col-span-7 flex flex-col gap-1.5">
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
            <div className="lg:col-span-3 flex flex-col gap-1.5">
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
            <div className="lg:col-span-2">
              <Button type="submit" className="w-full h-9" disabled={saving}>
                <Plus aria-hidden="true" data-icon="inline-start" />
                Añadir
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Filter tabs */}
      <Tabs value={scopeFilter} onValueChange={setScopeFilter} className="flex flex-col gap-4">
        <TabsList className="group-data-[orientation=horizontal]/tabs:h-auto w-full sm:w-fit flex-wrap justify-start gap-1">
            <TabsTrigger value="all_filter" className="flex-none h-8 gap-1.5">
              <span>Todas</span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {rules.length}
              </span>
            </TabsTrigger>
            <TabsTrigger value="onboarding" className="flex-none h-8 gap-1.5">
              <span>Onboarding</span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {onboardingCount}
              </span>
            </TabsTrigger>
            <TabsTrigger value="learned" className="flex-none h-8 gap-1.5">
              <span>Aprendidas</span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {learnedCount}
              </span>
            </TabsTrigger>
            <TabsTrigger value="video" className="flex-none h-8 gap-1.5">
              <span>Vídeo</span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {videoCount}
              </span>
            </TabsTrigger>
            <TabsTrigger value="copy" className="flex-none h-8 gap-1.5">
              <span>Copy</span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {copyCount}
              </span>
            </TabsTrigger>
          </TabsList>

        {/* Rules Table */}
        <TabsContent value={scopeFilter} className="mt-0">
          {filteredRules.length === 0 ? (
            <EmptyStateCard
              icon={BookMarked}
              title="Sin reglas en esta vista"
              description="Añade una regla manual arriba o guarda una automáticamente al pedir cambios sobre una vista previa."
            />
          ) : (
            <Card className="overflow-hidden py-0 gap-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Regla y origen</TableHead>
                    <TableHead className="hidden lg:table-cell">Ámbito</TableHead>
                    <TableHead className="hidden xl:table-cell">Fecha</TableHead>
                    <TableHead className="pr-4 text-right">Estado</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredRules.map((rule) => {
                    const isLearned = rule.source.kind === "correction";
                    return (
                      <TableRow
                        key={rule.id}
                        className={cn(
                          !rule.active && "opacity-65 bg-muted/35",
                          rule.active && isLearned && "bg-primary/5"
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
                                <ToneBadge tone="neutral">Onboarding</ToneBadge>
                              ) : (
                                <ToneBadge tone="neutral">Manual</ToneBadge>
                              )}
                              <span className="lg:hidden">
                                <ToneBadge tone="neutral">
                                  {RULE_SCOPE_LABELS[rule.scope] ?? rule.scope}
                                </ToneBadge>
                              </span>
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
        </TabsContent>
      </Tabs>
    </div>
  );
}
