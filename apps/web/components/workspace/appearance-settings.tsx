"use client";

import { Check, LayoutGrid, Monitor, Moon, Palette, Sun } from "lucide-react";
import { useWorkspaceTheme } from "@/components/workspace/theme-provider";
import { PageBody } from "@/components/workspace/page-layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DEFAULT_THEME, THEME_PRESETS, type WorkspaceTheme } from "@/lib/workspace-theme";

const modes = [
  { value: "light", label: "Claro", icon: Sun },
  { value: "dark", label: "Oscuro", icon: Moon },
  { value: "system", label: "Sistema", icon: Monitor },
] as const;

export function AppearanceSettings() {
  const { theme, updateTheme } = useWorkspaceTheme();
  const update = (patch: Partial<WorkspaceTheme>) => updateTheme({ ...theme, ...patch });

  return (
    <PageBody variant="grid" className="gap-4">
      <Card className="py-4 gap-3">
        <CardHeader className="px-4">
          <CardTitle as="h2" className="flex items-center gap-2 text-base"><Palette aria-hidden="true" className="size-4 text-primary" /> Apariencia</CardTitle>
          <CardDescription>Elige el modo de color y los detalles del espacio de trabajo.</CardDescription>
        </CardHeader>
        <CardContent className="px-4">
          <FieldGroup className="gap-3.5">
            <ToggleGroup
              type="single"
              variant="outline"
              className="flex-wrap"
              aria-label="Modo de color"
              value={theme.mode}
              onValueChange={(mode) => {
                if (mode === "light" || mode === "dark" || mode === "system") update({ mode });
              }}
            >
              {modes.map(({ value, label, icon: Icon }) => (
                <ToggleGroupItem key={value} value={value}><Icon aria-hidden="true" />{label}</ToggleGroupItem>
              ))}
            </ToggleGroup>
            <Field orientation="horizontal">
              <Switch id="custom-theme" checked={theme.custom} onCheckedChange={(custom) => update({ custom })} />
              <FieldLabel htmlFor="custom-theme">Tema personalizado</FieldLabel>
            </Field>
            {theme.custom ? (
              <FieldGroup className="workspace-view-enter gap-3">
                <Field className="gap-1.5">
                  <span className="text-sm font-medium" id="theme-presets">Preajustes</span>
                  <ToggleGroup type="single" variant="outline" aria-labelledby="theme-presets" className="flex-wrap gap-1 [--gap:1]"
                    value={THEME_PRESETS.find(({ primary, accent }) => theme.primary.toLowerCase() === primary.toLowerCase() && theme.accent.toLowerCase() === accent.toLowerCase())?.name ?? ""}
                    onValueChange={(name) => {
                      const preset = THEME_PRESETS.find((item) => item.name === name);
                      if (preset) update({ primary: preset.primary, accent: preset.accent });
                    }}
                  >
                    {THEME_PRESETS.map(({ name, primary }) => (
                      <ToggleGroupItem key={name} value={name} className="gap-1.5 h-8 text-xs">
                        <span className="size-3 rounded-full border border-current" style={{ backgroundColor: primary }} aria-hidden="true" />
                        {name}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  {(["primary", "accent"] as const).map((field) => (
                    <Field key={field} className="gap-1.5">
                      <FieldLabel htmlFor={field}>{field === "primary" ? "Color primario" : "Color de acento"}</FieldLabel>
                      <Input id={field} name={field} type="color" className="h-8 p-1" value={theme[field]} onChange={(event) => update({ [field]: event.target.value })} />
                    </Field>
                  ))}
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:items-end">
                  <Field className="gap-1.5">
                    <FieldLabel htmlFor="theme-radius">Radio de bordes <span className="tabular-nums text-muted-foreground">{theme.radius} px</span></FieldLabel>
                    <input id="theme-radius" name="radius" type="range" min={4} max={20} className="min-h-7 w-full accent-primary" value={theme.radius} onChange={(event) => update({ radius: event.target.valueAsNumber })} />
                  </Field>
                  <Field className="gap-1.5">
                    <span id="theme-density" className="text-sm font-medium">Densidad</span>
                    <ToggleGroup type="single" variant="outline" aria-labelledby="theme-density" value={theme.density}
                      onValueChange={(density) => {
                        if (density === "compact" || density === "comfortable") update({ density });
                      }}
                    >
                      <ToggleGroupItem value="comfortable" className="h-8 text-xs">Cómoda</ToggleGroupItem>
                      <ToggleGroupItem value="compact" className="h-8 text-xs">Compacta</ToggleGroupItem>
                    </ToggleGroup>
                  </Field>
                </div>
                <Button type="button" size="sm" variant="outline" className="self-start" onClick={() => updateTheme({ ...DEFAULT_THEME, mode: theme.mode, custom: true })}>Restablecer personalización</Button>
              </FieldGroup>
            ) : null}
          </FieldGroup>
        </CardContent>
      </Card>
      <Card className="py-4 gap-3">
        <CardHeader className="px-4">
          <CardTitle as="h2" className="flex items-center gap-2 text-base"><LayoutGrid aria-hidden="true" className="size-4 text-primary" /> Vista previa</CardTitle>
          <CardDescription>Los cambios se aplican al instante en el espacio de trabajo.</CardDescription>
        </CardHeader>
        <CardContent className="px-4">
          <div className="workspace-page-body flex flex-col rounded-lg border bg-background p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-accent p-3 text-accent-foreground">
              <p className="font-semibold">Estudio de contenido</p>
              <Badge variant="secondary"><Check aria-hidden="true" /> Aprobado</Badge>
            </div>
            <div>
              <p className="font-medium">Del banco al horno</p>
              <p className="text-sm text-muted-foreground">Revisión de vídeo · Instagram</p>
            </div>
            <span className="self-start rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground">Ver pieza</span>
          </div>
        </CardContent>
      </Card>
    </PageBody>
  );
}

