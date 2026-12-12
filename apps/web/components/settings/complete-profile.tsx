"use client";

import * as React from "react";
import { toast } from "sonner";
import type { Brand, Business, BusinessBundle, Preferences } from "@mos/schemas";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { ToneBadge } from "@/components/studio/ui-primitives";
import { api, ApiClientError } from "@/lib/api";
import { brandPatch, businessPatch } from "@/lib/business-patch";
import {
  pendingAfterGroupSave,
  PROFILE_GROUP_IDS,
  profileProgress,
  type ProfileGroupId,
} from "@/lib/profile-requirements";
import { GROUP_FORMS, type GroupChange } from "./profile-groups";

export interface CompleteProfileProps {
  bundle: BusinessBundle;
  /** Called with each piece the moment it is saved, so the rest of the page keeps the latest versions. */
  onBusinessChange: (business: Business) => void;
  onBrandChange: (brand: Brand) => void;
  onPreferencesChange: (preferences: Preferences) => void;
  /** Called after a group's data reached the server (even partly), so shared state such as the pre-action notices refreshes. */
  onSaved?: () => void;
}

/**
 * "Completa tu perfil": the data the onboarding left for later, in nine groups. Saving a
 * group writes only that group (merged into what the bundle already holds, with the
 * version it was read at) and takes its keys out of `business.pending`.
 */
export function CompleteProfile({ bundle, onBusinessChange, onBrandChange, onPreferencesChange, onSaved }: CompleteProfileProps) {
  const [current, setCurrent] = React.useState(bundle);
  const [generation, setGeneration] = React.useState(0);
  const [savingId, setSavingId] = React.useState<ProfileGroupId | null>(null);
  const [errors, setErrors] = React.useState<Partial<Record<ProfileGroupId, { message: string; conflict: boolean }>>>({});
  const [reloading, setReloading] = React.useState(false);
  const busy = React.useRef(false);
  const progress = profileProgress(current);
  const businessId = current.business.id;

  const setError = (id: ProfileGroupId, error: { message: string; conflict: boolean } | null) =>
    setErrors((prev) => {
      const next = { ...prev };
      if (error) next[id] = error;
      else delete next[id];
      return next;
    });

  const saveGroup = async (id: ProfileGroupId, change: GroupChange) => {
    if (busy.current) return;
    busy.current = true;
    setSavingId(id);
    setError(id, null);
    let next = current;
    // What the three writes (brand, preferences, business) already stored when one of them fails.
    const saved: string[] = [];
    try {
      if (change.brand) {
        const brand = await api.updateBrand(businessId, brandPatch(next.brand, change.brand));
        if (brand.businessId !== businessId) throw new Error("La API devolvió datos de otro negocio.");
        next = { ...next, brand };
        setCurrent(next);
        onBrandChange(brand);
        saved.push("la marca");
      }
      if (change.preferences) {
        const preferences = await api.updatePreferences(businessId, change.preferences, next.preferences.version);
        next = { ...next, preferences };
        setCurrent(next);
        onPreferencesChange(preferences);
        saved.push("las preferencias");
      }
      // The business is always written last: it carries the group's `pending` keys.
      const draft: BusinessBundle = { ...next, business: { ...next.business, ...change.business } };
      const business = await api.updateBusiness(
        businessId,
        businessPatch(next.business, {
          ...change.business,
          pending: pendingAfterGroupSave(next.business.pending, id, draft),
        }),
      );
      if (business.id !== businessId) throw new Error("La API devolvió datos de otro negocio.");
      next = { ...next, business };
      setCurrent(next);
      onBusinessChange(business);
      onSaved?.();
      toast.success(`${GROUP_FORMS[id].title} guardado`);
    } catch (err) {
      const conflict = err instanceof ApiClientError && err.isVersionConflict;
      // The group is stored in up to three requests: say which part made it and what to do.
      const partial = saved.length > 0;
      if (partial) onSaved?.();
      const base = conflict
        ? "Esto cambió mientras lo editabas."
        : err instanceof Error ? err.message : "No se pudieron guardar los cambios.";
      const what = partial
        ? ` Ya se guardaron ${saved.join(" y ")}, pero faltan los datos del negocio y el bloque sigue pendiente.`
        : " No se guardó nada.";
      const todo = conflict
        ? " Carga la versión actual y vuelve a guardar el bloque."
        : " Revisa el error y vuelve a guardar el bloque.";
      setError(id, { conflict, message: `${base}${what}${todo}` });
    } finally {
      busy.current = false;
      setSavingId(null);
    }
  };

  const reload = async (id: ProfileGroupId) => {
    setReloading(true);
    try {
      const latest = await api.getBusiness(businessId);
      if (latest.business.id !== businessId) throw new Error("La API devolvió datos de otro negocio.");
      setCurrent(latest);
      onBusinessChange(latest.business);
      onBrandChange(latest.brand);
      onPreferencesChange(latest.preferences);
      setErrors({});
      setGeneration((n) => n + 1);
    } catch (err) {
      setError(id, { conflict: false, message: err instanceof Error ? err.message : "No se pudo cargar la versión actual." });
    } finally {
      setReloading(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Card className="gap-3 py-4">
        <CardHeader className="px-4">
          <CardTitle as="h2" className="text-base font-semibold">
            Completa tu perfil
          </CardTitle>
          <CardDescription className="text-xs">
            Lo que no preguntamos al crear el negocio. Cada bloque es opcional: guardarlo, aunque dejes los valores por defecto, lo marca como hecho.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 px-4">
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="font-medium">
              {progress.done} de {progress.total} completos
            </span>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">{Math.round((progress.done / progress.total) * 100)}%</span>
          </div>
          <Progress value={(progress.done / progress.total) * 100} aria-label={`Perfil completado: ${progress.done} de ${progress.total}`} />
        </CardContent>
      </Card>

      {PROFILE_GROUP_IDS.map((id) => {
        const { title, description, Form } = GROUP_FORMS[id];
        const filled = !progress.pendingGroups.includes(id);
        const error = errors[id];
        return (
          <Card key={`${id}-${generation}`} className="gap-3 py-4" data-testid={`profile-group-${id}`}>
            <CardHeader className="px-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle as="h3" className="text-sm font-semibold">
                  {title}
                </CardTitle>
                <ToneBadge tone={filled ? "success" : "warning"} dot>
                  {filled ? "Completo" : "Pendiente"}
                </ToneBadge>
              </div>
              <CardDescription className="text-xs">{description}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 px-4">
              {error ? (
                <Alert variant="destructive" className="py-2">
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-2 text-xs text-destructive">
                    <span>{error.message}</span>
                    {error.conflict ? (
                      <Button type="button" size="xs" variant="outline" disabled={reloading} onClick={() => void reload(id)}>
                        Cargar versión actual
                      </Button>
                    ) : null}
                  </AlertDescription>
                </Alert>
              ) : null}
              <Form
                business={current.business}
                brand={current.brand}
                preferences={current.preferences}
                saving={savingId === id}
                save={(change) => saveGroup(id, change)}
              />
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
