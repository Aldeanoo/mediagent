"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, BookMarked, Plus, Repeat } from "lucide-react";
import type { StyleRule } from "@mos/schemas";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { SegmentedTabs, SelectField, Switch } from "@/components/ui/controls";
import { Input, Label } from "@/components/ui/input";
import { api, ApiClientError } from "@/lib/api";
import { formatDateShort, RULE_SCOPE_LABELS } from "@/lib/utils";

const SCOPE_OPTIONS = [
  { value: "all", label: "Todo el contenido" },
  { value: "video", label: "Vídeo y reels" },
  { value: "photo", label: "Fotografía" },
  { value: "copy", label: "Textos y subtítulos" },
  { value: "web", label: "Sitio web" },
];

export default function RulesPage() {
  const { activeBusinessId, activeBundle, refreshAll } = useWorkspace();
  const [scopeFilter, setScopeFilter] = React.useState<string>("all_filter");
  const [newText, setNewText] = React.useState("");
  const [newScope, setNewScope] = React.useState<StyleRule["scope"]>("video");
  const [saving, setSaving] = React.useState(false);
  const [togglingId, setTogglingId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  if (!activeBusinessId || !activeBundle) {
    return (
      <Card>
        <CardContent className="py-10 text-center text-sm text-ink-muted">
          Selecciona un negocio para ver sus reglas editoriales.
        </CardContent>
      </Card>
    );
  }

  const rules = activeBundle.preferences.rules;
  const filteredRules =
    scopeFilter === "all_filter"
      ? rules
      : scopeFilter === "learned"
        ? rules.filter((r) => r.source.kind === "correction")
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
      await api.setRuleActive(activeBusinessId, rule.id, nextActive, activeBundle.preferences.version);
      await refreshAll();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No se pudo actualizar el estado de la regla."
      );
      if (err instanceof ApiClientError && err.isVersionConflict) await refreshAll();
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-3xl font-semibold text-ink">
          Reglas del negocio
        </h1>
        <p className="text-sm text-ink-muted max-w-2xl">
          Estas indicaciones guían al agente al planificar cada reel, foto o texto y se comprueban
          en el control de calidad antes de enviarte una preview.
        </p>
      </div>

      {/* Add manual rule */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Añadir regla manual</CardTitle>
          <CardDescription>
            Anota cualquier criterio que quieras que el estudio respete siempre.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {error ? (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2 rounded-lg border border-[#ecc0c0] bg-error-soft p-3 text-xs text-error"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          ) : null}

          <form onSubmit={handleAddRule} className="grid gap-3 sm:grid-cols-12 items-end">
            <div className="sm:col-span-7 space-y-1.5">
              <Label htmlFor="new-rule-text">Regla</Label>
              <Input
                id="new-rule-text"
                placeholder="Ej. Nunca recortar el borde de la pizza en los planos cenitales."
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
                disabled={saving}
              />
            </div>
            <div className="sm:col-span-3 space-y-1.5">
              <Label htmlFor="new-rule-scope">Aplica a</Label>
              <SelectField
                id="new-rule-scope"
                value={newScope}
                onValueChange={(v) => setNewScope(v as StyleRule["scope"])}
                options={SCOPE_OPTIONS}
                disabled={saving}
              />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" variant="primary" className="w-full" disabled={saving}>
                <Plus className="h-4 w-4" />
                Añadir
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Filter tabs */}
      <SegmentedTabs
        value={scopeFilter}
        onValueChange={setScopeFilter}
        items={[
          { value: "all_filter", label: "Todas", count: rules.length },
          {
            value: "learned",
            label: "Aprendidas de correcciones",
            count: rules.filter((r) => r.source.kind === "correction").length,
          },
          {
            value: "video",
            label: "Vídeo",
            count: rules.filter((r) => r.scope === "video").length,
          },
          {
            value: "copy",
            label: "Copy",
            count: rules.filter((r) => r.scope === "copy").length,
          },
        ]}
      />

      {/* Rules list */}
      {filteredRules.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center space-y-2">
            <BookMarked className="h-8 w-8 mx-auto text-ink-subtle" />
            <p className="text-sm text-ink-muted">
              No hay reglas en esta vista todavía. Añade una manualmente o guarda una al pedir
              cambios sobre una preview.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredRules.map((rule) => (
            <Card
              key={rule.id}
              className={rule.active ? "" : "opacity-70 bg-muted/40"}
            >
              <CardContent className="p-5 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {rule.source.kind === "correction" ? (
                      <Badge variant="accent">
                        <Repeat className="h-3 w-3" />
                        Corrección aprendida
                      </Badge>
                    ) : rule.source.kind === "onboarding" ? (
                      <Badge variant="neutral">Onboarding</Badge>
                    ) : (
                      <Badge variant="neutral">Manual</Badge>
                    )}
                    <Badge variant="neutral">
                      {RULE_SCOPE_LABELS[rule.scope] ?? rule.scope}
                    </Badge>
                    <span className="text-xs text-ink-subtle">
                      {formatDateShort(rule.createdAt)}
                    </span>
                  </div>

                  <p className="text-sm sm:text-base font-medium text-ink leading-relaxed">
                    {rule.text}
                  </p>

                  {rule.source.kind === "correction" ? (
                    <div className="rounded-lg border border-border bg-canvas p-3 text-xs text-ink-muted space-y-1">
                      <p>
                        Origen: «{rule.source.feedback}»
                      </p>
                      <Link
                        href={`/app/studio/${rule.source.contentId}?rev=${rule.source.revisionId}`}
                        className="inline-block font-medium text-accent hover:text-accent-hover"
                      >
                        Ver revisión de origen ({rule.source.revisionId.slice(0, 14)}…)
                      </Link>
                    </div>
                  ) : null}
                </div>

                <div className="flex items-center gap-2.5 shrink-0 pt-1">
                  <span className="text-xs text-ink-muted">
                    {rule.active ? "Activa" : "Pausada"}
                  </span>
                  <Switch
                    checked={rule.active}
                    disabled={togglingId === rule.id}
                    aria-label={`Activar o desactivar regla: ${rule.text}`}
                    onCheckedChange={(checked) => void handleToggleRule(rule, checked)}
                  />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
