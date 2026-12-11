"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react";
import type { Business } from "@mos/schemas";
import { api, ApiClientError, type CreateBusinessInput } from "@/lib/api";
import { isMockMode } from "@/lib/env";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn, PLATFORM_LABELS, slugify } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CheckboxField, SelectField, Switch } from "@/components/ui/controls";
import { Input, Label, Textarea } from "@/components/ui/input";

type Channel = Business["channels"][number];

const ALL_CHANNELS: Channel[] = [
  "instagram",
  "tiktok",
  "facebook",
  "youtube",
  "website",
  "google_business",
  "other",
];

const LANGUAGE_OPTIONS = [
  { value: "es", label: "Español" },
  { value: "it", label: "Italiano" },
  { value: "en", label: "Inglés" },
  { value: "fr", label: "Francés" },
  { value: "pt", label: "Portugués" },
  { value: "ca", label: "Catalán" },
];

const STEPS = [
  { id: "business", title: "Tu negocio", summary: "Nombre, oferta y ubicación" },
  { id: "channels", title: "Idiomas y canales", summary: "Dónde y en qué idioma hablas" },
  { id: "brand", title: "Identidad y personas", summary: "Tono, colores y protagonistas" },
  { id: "editing", title: "Edición de vídeo", summary: "Subtítulos, cierre, música y ritmo" },
  { id: "contact", title: "Contacto y horarios", summary: "Datos públicos del negocio" },
] as const;

interface ProtagonistDraft {
  name: string;
  role: string;
  mustAppear: boolean;
}

function PendingToggle({
  fieldPath,
  pending,
  onToggle,
}: {
  fieldPath: string;
  pending: Set<string>;
  onToggle: (path: string) => void;
}) {
  const isPending = pending.has(fieldPath);
  return (
    <button
      type="button"
      onClick={() => onToggle(fieldPath)}
      aria-pressed={isPending}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-[var(--radius-sm)] border px-2.5 text-xs font-medium transition-colors cursor-pointer shrink-0",
        isPending
          ? "border-[#e6c993] bg-warn-soft text-warn"
          : "border-border bg-canvas text-ink-muted hover:border-border-strong hover:bg-muted hover:text-ink"
      )}
    >
      <Clock className="h-3.5 w-3.5" />
      <span>{isPending ? "Pendiente (quitar)" : "Lo dejo pendiente"}</span>
    </button>
  );
}

export function OnboardingWizard() {
  const router = useRouter();
  const mock = isMockMode();
  const [authReady, setAuthReady] = React.useState(() => mock);
  const [stepIndex, setStepIndex] = React.useState(0);
  const submittingRef = React.useRef(false);
  const [authAttempt, retryAuth] = React.useReducer((count: number) => count + 1, 0);
  const [authError, setAuthError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (mock) {
      setAuthReady(true);
      return;
    }
    setAuthError(null);
    const client = getSupabaseBrowserClient();
    if (!client) {
      setAuthError("Supabase Auth todavía no está configurado.");
      return;
    }
    let mounted = true;
    void client.auth
      .getSession()
      .then(({ data, error: sessionError }) => {
        if (sessionError) throw sessionError;
        if (!mounted) return;
        if (!data.session?.access_token) {
          router.replace("/auth/login?next=/onboarding");
          return;
        }
        setAuthReady(true);
      })
      .catch(() => {
        if (mounted) setAuthError("No se pudo comprobar tu sesión. Vuelve a intentarlo.");
      });
    return () => {
      mounted = false;
    };
  }, [authAttempt, mock, router]);

  // Step 1: Business basics
  const [name, setName] = React.useState("");
  const [sector, setSector] = React.useState("");
  const [offering, setOffering] = React.useState("");
  const [audience, setAudience] = React.useState("");
  const [city, setCity] = React.useState("");
  const [region, setRegion] = React.useState("");
  const [country, setCountry] = React.useState("");
  const [address, setAddress] = React.useState("");

  // Step 2: Languages, goals, channels
  const [uiLang, setUiLang] = React.useState("es");
  const [contentLang, setContentLang] = React.useState("es");
  const [goalInput, setGoalInput] = React.useState("");
  const [goals, setGoals] = React.useState<string[]>([]);
  const [channels, setChannels] = React.useState<Channel[]>(["instagram", "tiktok"]);

  // Step 3: Brand & protagonists
  const [tone, setTone] = React.useState("");
  const [colors, setColors] = React.useState<string[]>([]);
  const [newColor, setNewColor] = React.useState("#2D6A4F");
  const [protagonists, setProtagonists] = React.useState<ProtagonistDraft[]>([
    { name: "", role: "", mustAppear: true },
  ]);

  // Step 4: Editing preferences
  const [subtitlesEnabled, setSubtitlesEnabled] = React.useState(true);
  const [subtitlesStyle, setSubtitlesStyle] = React.useState<"karaoke" | "static" | "none">(
    "karaoke"
  );
  const [subtitlesPosition, setSubtitlesPosition] = React.useState<"bottom" | "middle" | "top">(
    "bottom"
  );
  const [activeWordColor, setActiveWordColor] = React.useState("#B83823");
  const [closingEnabled, setClosingEnabled] = React.useState(false);
  const [closingDuration, setClosingDuration] = React.useState(3);
  const [musicEnabled, setMusicEnabled] = React.useState(false);
  const [musicSource, setMusicSource] = React.useState<"epidemic" | "local" | "none">("local");
  const [musicMood, setMusicMood] = React.useState("");
  const [hookSeconds, setHookSeconds] = React.useState(3);
  const [shotMin, setShotMin] = React.useState(2);
  const [shotMax, setShotMax] = React.useState(3);
  const [dialogueLed, setDialogueLed] = React.useState(true);
  const [defaultFormat, setDefaultFormat] = React.useState<"9:16" | "4:5" | "1:1" | "16:9">("9:16");
  const [colorProfile, setColorProfile] = React.useState<"natural" | "warm-natural" | "none">(
    "warm-natural"
  );

  // Step 5: Contact & hours
  const [phone, setPhone] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [website, setWebsite] = React.useState("");
  const [hours, setHours] = React.useState("");
  const [instagramHandle, setInstagramHandle] = React.useState("");
  const [tiktokHandle, setTiktokHandle] = React.useState("");

  // Unknown fields marked "Lo dejo pendiente"
  const [pending, setPending] = React.useState<Set<string>>(() => new Set(["brand.logoPath"]));

  const togglePending = (fieldPath: string) => {
    setPending((prev) => {
      const next = new Set(prev);
      if (next.has(fieldPath)) {
        next.delete(fieldPath);
      } else {
        next.add(fieldPath);
      }
      return next;
    });
  };

  const toggleChannel = (ch: Channel) => {
    setChannels((prev) =>
      prev.includes(ch) ? prev.filter((item) => item !== ch) : [...prev, ch]
    );
  };

  const addGoal = () => {
    const trimmed = goalInput.trim();
    if (!trimmed) return;
    if (!goals.includes(trimmed)) {
      setGoals((prev) => [...prev, trimmed]);
    }
    setGoalInput("");
  };

  const addColor = () => {
    if (!/^#[0-9a-fA-F]{6}$/.test(newColor)) return;
    if (!colors.includes(newColor.toUpperCase()) && !colors.includes(newColor)) {
      setColors((prev) => [...prev, newColor]);
    }
  };

  const canContinueStep = () => {
    if (stepIndex === 0) return name.trim().length >= 2;
    return true;
  };

  const handleNext = () => {
    setError(null);
    if (!canContinueStep()) {
      setError("Escribe al menos el nombre de tu negocio para continuar.");
      return;
    }
    setStepIndex((idx) => Math.min(STEPS.length - 1, idx + 1));
  };

  const handleBack = () => {
    setError(null);
    setStepIndex((idx) => Math.max(0, idx - 1));
  };

  const handleFinish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authReady || submittingRef.current) return;
    if (stepIndex < STEPS.length - 1) {
      handleNext();
      return;
    }
    setError(null);

    if (name.trim().length < 2) {
      setStepIndex(0);
      setError("El nombre del negocio es obligatorio.");
      return;
    }

    const social: Record<string, string> = {};
    if (instagramHandle.trim()) social.instagram = instagramHandle.trim();
    if (tiktokHandle.trim()) social.tiktok = tiktokHandle.trim();

    const validProtagonists = pending.has("brand.protagonists")
      ? []
      : protagonists
          .filter((p) => p.name.trim().length > 0)
          .map((p) => ({
            name: p.name.trim(),
            role: p.role.trim() || undefined,
            mustAppear: p.mustAppear,
          }));

    const payload: CreateBusinessInput = {
      business: {
        slug: slugify(name),
        name: name.trim(),
        isExample: mock,
        sector: pending.has("sector") ? undefined : sector.trim() || undefined,
        offering: pending.has("offering") ? undefined : offering.trim() || undefined,
        audience: pending.has("audience") ? undefined : audience.trim() || undefined,
        location: {
          city: city.trim() || undefined,
          region: region.trim() || undefined,
          country: country.trim() || undefined,
          address: pending.has("location.address") ? undefined : address.trim() || undefined,
        },
        languages: {
          ui: uiLang,
          content: contentLang,
        },
        goals,
        channels,
        contact: {
          phone: pending.has("contact.phone") ? undefined : phone.trim() || undefined,
          email: pending.has("contact.email") ? undefined : email.trim() || undefined,
          website: pending.has("contact.website") ? undefined : website.trim() || undefined,
          hours: pending.has("contact.hours") ? undefined : hours.trim() || undefined,
          social,
        },
        pending: Array.from(pending),
      },
      brand: {
        tone: pending.has("brand.tone") ? undefined : tone.trim() || undefined,
        colors: pending.has("brand.colors") ? [] : colors,
        fonts: {},
        protagonists: validProtagonists,
      },
      preferences: {
        editing: {
          previewResolution: "720p",
          finalResolution: "1080p",
          defaultFormat,
          fps: 30,
          colorProfile,
          dialogueLed,
          hookSeconds: Math.max(1, Number(hookSeconds) || 3),
          shotChangeSeconds: [
            Math.max(1, Number(shotMin) || 2),
            Math.max(1, Number(shotMin) || 2, Number(shotMax) || 3),
          ],
          subtitles: {
            enabled: subtitlesEnabled,
            language: contentLang,
            style: subtitlesEnabled ? subtitlesStyle : "none",
            position: subtitlesPosition,
            activeWordColor,
          },
          closingCard: {
            enabled: pending.has("preferences.closingCard") ? false : closingEnabled,
            durationSec: Math.max(1, Number(closingDuration) || 3),
          },
          music: {
            enabled: pending.has("preferences.music") ? false : musicEnabled,
            source:
              pending.has("preferences.music") || !musicEnabled ? "none" : musicSource,
            mood:
              pending.has("preferences.music") || !musicEnabled
                ? undefined
                : musicMood.trim() || undefined,
            duckUnderVoiceDb: -14,
          },
        },
        photo: {
          aspect: "4:5",
          keepNaturalColor: true,
        },
        rules: [],
      },
    };

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const created = await api.createBusiness(payload);
      try {
        window.localStorage.setItem("mos_active_business_id", created.business.id);
      } catch {
        // Profile creation succeeded even if browser storage is disabled.
      }
      router.push("/app");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("No se pudo crear el negocio.");
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const currentStep = STEPS[stepIndex]!;

  if (!authReady) {
    return (
      <div className="min-h-dvh bg-canvas text-ink flex items-center justify-center px-5">
        {authError ? (
          <Card className="w-full max-w-sm">
            <CardContent className="p-6 space-y-4">
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[#ecc0c0] bg-error-soft p-3 text-sm text-error"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
              <Button type="button" variant="outline" className="w-full" onClick={retryAuth}>
                Reintentar
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="flex items-center gap-2.5 text-sm text-ink-muted">
            <Loader2 className="h-4 w-4 animate-spin text-accent" />
            <span>Comprobando sesión…</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-canvas text-ink flex flex-col">
      <header className="sticky top-0 z-20 border-b border-border bg-canvas/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link
            href="/app"
            className="flex items-center gap-2.5 font-display text-lg font-semibold tracking-tight text-ink"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] bg-accent text-sm font-semibold text-canvas">
              M
            </span>
            <span>Marketing OS</span>
          </Link>

          <div className="flex items-center gap-2.5">
            {mock ? (
              <Badge variant="accent" className="hidden sm:inline-flex">
                Datos de demostración
              </Badge>
            ) : null}
            <Button variant="ghost" size="sm" asChild>
              <Link href="/app">Ir al panel</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-8 sm:px-8 sm:py-12">
        <div className="mb-8 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="font-display text-3xl font-semibold leading-tight text-ink sm:text-[2.125rem]">
              Configura tu negocio
            </h1>
            <span className="font-mono text-xs text-ink-subtle tabular-nums">
              Paso {stepIndex + 1} de {STEPS.length}
            </span>
          </div>
          <p className="max-w-[62ch] text-sm leading-relaxed text-ink-muted sm:text-[15px]">
            Cuéntanos lo esencial para que el agente edite, escriba y proponga campañas con tu voz.
            Si algo no lo sabes ahora, pulsa{" "}
            <strong className="font-medium text-ink">Lo dejo pendiente</strong> para completarlo
            más adelante.
          </p>
        </div>

        {/* Mobile compact progress rail */}
        <div className="mb-6 sm:hidden space-y-2" aria-label="Progreso de configuración">
          <div className="grid grid-cols-5 gap-1.5">
            {STEPS.map((step, idx) => {
              const done = idx < stepIndex;
              const active = idx === stepIndex;
              return (
                <button
                  key={step.id}
                  type="button"
                  disabled={submitting}
                  aria-label={`Ir al paso ${idx + 1}: ${step.title}`}
                  onClick={() => {
                    if (idx <= stepIndex || canContinueStep()) setStepIndex(idx);
                  }}
                  className={cn(
                    "h-2 rounded-full transition-colors cursor-pointer",
                    active ? "bg-accent" : done ? "bg-ok" : "bg-subtle"
                  )}
                />
              );
            })}
          </div>
          <p className="text-xs text-ink-muted">
            <span className="font-medium text-ink">{currentStep.title}</span> — {currentStep.summary}
          </p>
        </div>

        {/* Desktop 5-step architectural stepper */}
        <ol
          className="mb-8 hidden sm:grid sm:grid-cols-5 gap-2"
          aria-label="Pasos de configuración"
        >
          {STEPS.map((step, idx) => {
            const done = idx < stepIndex;
            const active = idx === stepIndex;
            return (
              <li key={step.id} className="min-w-0">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    if (idx <= stepIndex || canContinueStep()) setStepIndex(idx);
                  }}
                  className={cn(
                    "w-full text-left rounded-[var(--radius-md)] border px-3 py-2.5 transition-colors cursor-pointer",
                    active
                      ? "border-accent bg-panel shadow-panel"
                      : done
                        ? "border-[#bdd9ca] bg-ok-soft/55 hover:bg-ok-soft/80"
                        : "border-border bg-muted/45 text-ink-muted hover:border-border-strong hover:bg-muted/75"
                  )}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={cn(
                        "font-mono text-[11px] tabular-nums",
                        active ? "text-accent font-medium" : done ? "text-ok" : "text-ink-subtle"
                      )}
                    >
                      0{idx + 1}
                    </span>
                    {done ? <Check className="h-3.5 w-3.5 text-ok" /> : null}
                  </div>
                  <span className="mt-1 block truncate text-xs font-medium text-ink">
                    {step.title}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>

        <form onSubmit={handleFinish}>
          <Card>
            <CardHeader className="border-b border-border pb-5">
              <CardTitle className="text-xl">{currentStep.title}</CardTitle>
              <CardDescription>{currentStep.summary}</CardDescription>
            </CardHeader>

            <CardContent className="space-y-6 pt-6">
              {error ? (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[#ecc0c0] bg-error-soft p-3 text-sm text-error"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              ) : null}

              {/* STEP 1 */}
              {stepIndex === 0 ? (
                <div className="space-y-5">
                  <div className="space-y-1.5">
                    <Label htmlFor="wiz-name">Nombre del negocio *</Label>
                    <Input
                      id="wiz-name"
                      placeholder="Ej. Pizzeria Fuoco Lento"
                      value={name}
                      aria-invalid={Boolean(error && name.trim().length < 2)}
                      onChange={(e) => setName(e.target.value)}
                      required
                    />
                    <p className="min-h-[1.25rem] text-xs text-ink-subtle">
                      {name.trim() ? (
                        <>
                          Carpeta del espacio:{" "}
                          <code className="font-mono text-ink-muted">
                            workspaces/{slugify(name)}
                          </code>
                        </>
                      ) : (
                        "Usa el nombre comercial tal como aparece en tu local o redes."
                      )}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Label htmlFor="wiz-sector">Sector</Label>
                      <PendingToggle
                        fieldPath="sector"
                        pending={pending}
                        onToggle={togglePending}
                      />
                    </div>
                    <Input
                      id="wiz-sector"
                      placeholder="Ej. Pizzería artesanal, panadería de masa madre, taller de cerámica..."
                      value={sector}
                      disabled={pending.has("sector")}
                      onChange={(e) => setSector(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Label htmlFor="wiz-offering">¿Qué vendes y qué te hace especial?</Label>
                      <PendingToggle
                        fieldPath="offering"
                        pending={pending}
                        onToggle={togglePending}
                      />
                    </div>
                    <Textarea
                      id="wiz-offering"
                      placeholder="Describe tus productos o servicios principales tal como se lo explicarías a un cliente."
                      value={offering}
                      disabled={pending.has("offering")}
                      onChange={(e) => setOffering(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Label htmlFor="wiz-audience">¿Quién es tu público?</Label>
                      <PendingToggle
                        fieldPath="audience"
                        pending={pending}
                        onToggle={togglePending}
                      />
                    </div>
                    <Textarea
                      id="wiz-audience"
                      placeholder="Ej. Vecinos del barrio, parejas entre semana, familias de fin de semana..."
                      value={audience}
                      disabled={pending.has("audience")}
                      onChange={(e) => setAudience(e.target.value)}
                    />
                  </div>

                  <div className="space-y-3 pt-4 border-t border-border">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-medium text-ink">Ubicación</span>
                      <PendingToggle
                        fieldPath="location.address"
                        pending={pending}
                        onToggle={togglePending}
                      />
                    </div>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="wiz-city">Ciudad</Label>
                        <Input
                          id="wiz-city"
                          placeholder="Madrid"
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="wiz-region">Región / Provincia</Label>
                        <Input
                          id="wiz-region"
                          placeholder="Comunidad de Madrid"
                          value={region}
                          onChange={(e) => setRegion(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="wiz-country">País</Label>
                        <Input
                          id="wiz-country"
                          placeholder="España"
                          value={country}
                          onChange={(e) => setCountry(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="wiz-address">Dirección del local</Label>
                      <Input
                        id="wiz-address"
                        placeholder="Calle del Horno Antiguo 14"
                        value={address}
                        disabled={pending.has("location.address")}
                        onChange={(e) => setAddress(e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              ) : null}

              {/* STEP 2 */}
              {stepIndex === 1 ? (
                <div className="space-y-6">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="wiz-ui-lang">Idioma de la aplicación e informes</Label>
                      <SelectField
                        id="wiz-ui-lang"
                        value={uiLang}
                        onValueChange={setUiLang}
                        options={LANGUAGE_OPTIONS}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="wiz-content-lang">
                        Idioma de tus subtítulos y textos publicados
                      </Label>
                      <SelectField
                        id="wiz-content-lang"
                        value={contentLang}
                        onValueChange={setContentLang}
                        options={LANGUAGE_OPTIONS}
                      />
                      <p className="text-xs text-ink-subtle">
                        Si hablas en italiano en cámara pero gestionas la app en español, elige
                        Italiano aquí.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <Label htmlFor="wiz-goal">Objetivos de marketing</Label>
                    <div className="flex gap-2">
                      <Input
                        id="wiz-goal"
                        placeholder="Ej. Llenar cenas de martes a jueves"
                        value={goalInput}
                        onChange={(e) => setGoalInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addGoal();
                          }
                        }}
                      />
                      <Button type="button" variant="secondary" size="md" onClick={addGoal}>
                        <Plus className="h-4 w-4" />
                        Añadir
                      </Button>
                    </div>
                    {goals.length > 0 ? (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {goals.map((g) => (
                          <span
                            key={g}
                            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-3 py-1 text-xs text-ink"
                          >
                            {g}
                            <button
                              type="button"
                              aria-label={`Quitar objetivo ${g}`}
                              onClick={() => setGoals((prev) => prev.filter((item) => item !== g))}
                              className="text-ink-muted hover:text-ink cursor-pointer"
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  <div className="space-y-2.5">
                    <Label>Canales donde quieres publicar</Label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {ALL_CHANNELS.map((ch) => {
                        const selected = channels.includes(ch);
                        return (
                          <button
                            key={ch}
                            type="button"
                            onClick={() => toggleChannel(ch)}
                            aria-pressed={selected}
                            className={cn(
                              "flex h-10 items-center justify-between rounded-[var(--radius-md)] border px-3 text-sm font-medium transition-colors cursor-pointer",
                              selected
                                ? "border-accent bg-accent-soft text-accent"
                                : "border-border bg-panel text-ink-muted hover:border-border-strong hover:bg-muted hover:text-ink"
                            )}
                          >
                            <span className="truncate">{PLATFORM_LABELS[ch] ?? ch}</span>
                            {selected ? <Check className="h-4 w-4 shrink-0" /> : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : null}

              {/* STEP 3 */}
              {stepIndex === 2 ? (
                <div className="space-y-6">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Label htmlFor="wiz-tone">Tono de voz</Label>
                      <PendingToggle
                        fieldPath="brand.tone"
                        pending={pending}
                        onToggle={togglePending}
                      />
                    </div>
                    <Textarea
                      id="wiz-tone"
                      placeholder="Ej. Cercano, orgulloso del oficio y sin frases vacías de marketing."
                      value={tone}
                      disabled={pending.has("brand.tone")}
                      onChange={(e) => setTone(e.target.value)}
                    />
                  </div>

                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Label>Colores de marca</Label>
                      <PendingToggle
                        fieldPath="brand.colors"
                        pending={pending}
                        onToggle={togglePending}
                      />
                    </div>
                    {!pending.has("brand.colors") ? (
                      <>
                        {colors.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-2">
                            {colors.map((hex) => (
                              <span
                                key={hex}
                                className="inline-flex items-center gap-2 rounded-[var(--radius-sm)] border border-border bg-canvas px-2.5 py-1.5 text-xs font-mono"
                              >
                                <span
                                  className="h-4 w-4 rounded-[4px] border border-border"
                                  style={{ backgroundColor: hex }}
                                />
                                {hex}
                                <button
                                  type="button"
                                  aria-label={`Quitar color ${hex}`}
                                  onClick={() =>
                                    setColors((prev) => prev.filter((item) => item !== hex))
                                  }
                                  className="text-ink-muted hover:text-ink cursor-pointer"
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        ) : null}
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="color"
                            aria-label="Elegir color de marca"
                            value={newColor}
                            onChange={(e) => setNewColor(e.target.value)}
                            className="h-10 w-12 cursor-pointer rounded-[var(--radius-md)] border border-border bg-panel p-1"
                          />
                          <Input
                            value={newColor}
                            onChange={(e) => setNewColor(e.target.value)}
                            className="w-32 font-mono"
                          />
                          <Button type="button" variant="secondary" size="md" onClick={addColor}>
                            Añadir color
                          </Button>
                        </div>
                      </>
                    ) : null}
                  </div>

                  <div className="rounded-[var(--radius-md)] border border-border bg-muted/55 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <p className="text-sm font-medium text-ink">Logotipo</p>
                      <p className="text-xs text-ink-muted">
                        Podrás subir el logotipo en alta resolución desde Configuración o en{" "}
                        <code className="font-mono">brand/logo.png</code>.
                      </p>
                    </div>
                    <Badge variant="warn">Pendiente para después</Badge>
                  </div>

                  <div className="space-y-3 pt-4 border-t border-border">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <Label>Protagonistas en cámara</Label>
                        <p className="text-xs text-ink-subtle">
                          ¿Quién sale normalmente en tus vídeos y quién debería aparecer siempre?
                        </p>
                      </div>
                      <PendingToggle
                        fieldPath="brand.protagonists"
                        pending={pending}
                        onToggle={togglePending}
                      />
                    </div>

                    {!pending.has("brand.protagonists") ? (
                      <div className="space-y-3">
                        {protagonists.map((person, idx) => (
                          <div
                            key={idx}
                            className="rounded-[var(--radius-md)] border border-border bg-canvas/75 p-4 space-y-3"
                          >
                            <div className="grid gap-3 sm:grid-cols-2">
                              <div className="space-y-1.5">
                                <Label htmlFor={`prot-name-${idx}`}>Nombre</Label>
                                <Input
                                  id={`prot-name-${idx}`}
                                  placeholder="Ej. Matteo Rossi"
                                  value={person.name}
                                  onChange={(e) =>
                                    setProtagonists((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, name: e.target.value } : item
                                      )
                                    )
                                  }
                                />
                              </div>
                              <div className="space-y-1.5">
                                <Label htmlFor={`prot-role-${idx}`}>Rol</Label>
                                <Input
                                  id={`prot-role-${idx}`}
                                  placeholder="Ej. Pizzaiolo y fundador"
                                  value={person.role}
                                  onChange={(e) =>
                                    setProtagonists((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, role: e.target.value } : item
                                      )
                                    )
                                  }
                                />
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <label className="inline-flex items-center gap-2 text-xs font-medium text-ink cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={person.mustAppear}
                                  onChange={(e) =>
                                    setProtagonists((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? { ...item, mustAppear: e.target.checked }
                                          : item
                                      )
                                    )
                                  }
                                  className="h-4 w-4 rounded accent-[#b83823]"
                                />
                                Debe aparecer siempre en cámara
                              </label>
                              {protagonists.length > 1 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setProtagonists((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="inline-flex items-center gap-1 text-xs text-ink-muted transition-colors hover:text-error cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  Quitar
                                </button>
                              ) : null}
                            </div>
                          </div>
                        ))}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            setProtagonists((prev) => [
                              ...prev,
                              { name: "", role: "", mustAppear: false },
                            ])
                          }
                        >
                          <Plus className="h-4 w-4" />
                          Añadir protagonista
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {/* STEP 4 */}
              {stepIndex === 3 ? (
                <div className="space-y-5">
                  {/* Subtitles */}
                  <div className="rounded-[var(--radius-md)] border border-border bg-canvas/75 p-4 space-y-4">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-medium text-ink">Subtítulos en reels</p>
                        <p className="text-xs text-ink-muted">
                          Se generan automáticamente en el idioma de contenido elegido (
                          {contentLang.toUpperCase()}).
                        </p>
                      </div>
                      <Switch
                        checked={subtitlesEnabled}
                        onCheckedChange={setSubtitlesEnabled}
                        aria-label="Activar subtítulos"
                      />
                    </div>

                    {subtitlesEnabled ? (
                      <div className="grid gap-4 sm:grid-cols-3 pt-3 border-t border-border">
                        <div className="space-y-1.5">
                          <Label htmlFor="wiz-sub-style">Estilo</Label>
                          <SelectField
                            id="wiz-sub-style"
                            value={subtitlesStyle}
                            onValueChange={(v) =>
                              setSubtitlesStyle(v as "karaoke" | "static" | "none")
                            }
                            options={[
                              { value: "karaoke", label: "Karaoke palabra a palabra" },
                              { value: "static", label: "Estático por frase" },
                            ]}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="wiz-sub-pos">Posición</Label>
                          <SelectField
                            id="wiz-sub-pos"
                            value={subtitlesPosition}
                            onValueChange={(v) =>
                              setSubtitlesPosition(v as "bottom" | "middle" | "top")
                            }
                            options={[
                              { value: "bottom", label: "Abajo (recomendado)" },
                              { value: "middle", label: "Centro" },
                              { value: "top", label: "Arriba" },
                            ]}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="wiz-sub-color">Color palabra activa</Label>
                          <div className="flex items-center gap-2">
                            <input
                              id="wiz-sub-color"
                              type="color"
                              value={activeWordColor}
                              onChange={(e) => setActiveWordColor(e.target.value)}
                              className="h-10 w-12 shrink-0 cursor-pointer rounded-[var(--radius-md)] border border-border bg-panel p-1"
                            />
                            <Input
                              value={activeWordColor}
                              onChange={(e) => setActiveWordColor(e.target.value)}
                              className="font-mono"
                            />
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </div>

                  {/* Closing card */}
                  <div className="rounded-[var(--radius-md)] border border-border bg-canvas/75 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-medium text-ink">Cierre de marca</p>
                        <p className="text-xs text-ink-muted">
                          Cartela final con tu nombre, dirección o logotipo al terminar el vídeo.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <PendingToggle
                          fieldPath="preferences.closingCard"
                          pending={pending}
                          onToggle={togglePending}
                        />
                        {!pending.has("preferences.closingCard") ? (
                          <Switch
                            checked={closingEnabled}
                            onCheckedChange={setClosingEnabled}
                            aria-label="Activar cierre de marca"
                          />
                        ) : null}
                      </div>
                    </div>
                    {closingEnabled && !pending.has("preferences.closingCard") ? (
                      <div className="max-w-xs space-y-1.5 pt-3 border-t border-border">
                        <Label htmlFor="wiz-closing-sec">Duración (segundos)</Label>
                        <Input
                          id="wiz-closing-sec"
                          type="number"
                          min={1}
                          max={10}
                          value={closingDuration}
                          onChange={(e) => setClosingDuration(Number(e.target.value))}
                        />
                      </div>
                    ) : null}
                  </div>

                  {/* Music */}
                  <div className="rounded-[var(--radius-md)] border border-border bg-canvas/75 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-medium text-ink">Música de fondo</p>
                        <p className="text-xs text-ink-muted">
                          Bajamos automáticamente el volumen cuando alguien habla en cámara.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <PendingToggle
                          fieldPath="preferences.music"
                          pending={pending}
                          onToggle={togglePending}
                        />
                        {!pending.has("preferences.music") ? (
                          <Switch
                            checked={musicEnabled}
                            onCheckedChange={setMusicEnabled}
                            aria-label="Activar música"
                          />
                        ) : null}
                      </div>
                    </div>
                    {musicEnabled && !pending.has("preferences.music") ? (
                      <div className="grid gap-3 sm:grid-cols-2 pt-3 border-t border-border">
                        <div className="space-y-1.5">
                          <Label htmlFor="wiz-music-src">Fuente de música</Label>
                          <SelectField
                            id="wiz-music-src"
                            value={musicSource}
                            onValueChange={(v) =>
                              setMusicSource(v as "epidemic" | "local" | "none")
                            }
                            options={[
                              { value: "local", label: "Pistas locales en tu workspace" },
                              { value: "epidemic", label: "Epidemic Sound" },
                            ]}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="wiz-music-mood">Estilo / ambiente musical</Label>
                          <Input
                            id="wiz-music-mood"
                            placeholder="Ej. Acústica italiana suave, jazz de barrio..."
                            value={musicMood}
                            onChange={(e) => setMusicMood(e.target.value)}
                          />
                        </div>
                      </div>
                    ) : null}
                  </div>

                  {/* Pace & hook */}
                  <div className="space-y-4 pt-2">
                    <p className="text-sm font-medium text-ink">Ritmo, gancho y acabado</p>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="wiz-format">Formato predeterminado</Label>
                        <SelectField
                          id="wiz-format"
                          value={defaultFormat}
                          onValueChange={(v) =>
                            setDefaultFormat(v as "9:16" | "4:5" | "1:1" | "16:9")
                          }
                          options={[
                            { value: "9:16", label: "Vertical 9:16 (Reels / TikTok)" },
                            { value: "4:5", label: "Retrato 4:5 (Feed)" },
                            { value: "1:1", label: "Cuadrado 1:1" },
                            { value: "16:9", label: "Horizontal 16:9 (YouTube)" },
                          ]}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="wiz-color-prof">Perfil de color</Label>
                        <SelectField
                          id="wiz-color-prof"
                          value={colorProfile}
                          onValueChange={(v) =>
                            setColorProfile(v as "natural" | "warm-natural" | "none")
                          }
                          options={[
                            { value: "warm-natural", label: "Cálido natural (cocina / oficio)" },
                            { value: "natural", label: "Natural neutro" },
                            { value: "none", label: "Sin ajuste de color" },
                          ]}
                        />
                      </div>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="wiz-hook">Gancho inicial (seg.)</Label>
                        <Input
                          id="wiz-hook"
                          type="number"
                          min={1}
                          max={10}
                          value={hookSeconds}
                          onChange={(e) => setHookSeconds(Number(e.target.value))}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="wiz-shot-min">Cambio de plano mín. (s)</Label>
                        <Input
                          id="wiz-shot-min"
                          type="number"
                          min={1}
                          max={15}
                          value={shotMin}
                          onChange={(e) => setShotMin(Number(e.target.value))}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="wiz-shot-max">Cambio de plano máx. (s)</Label>
                        <Input
                          id="wiz-shot-max"
                          type="number"
                          min={1}
                          max={20}
                          value={shotMax}
                          onChange={(e) => setShotMax(Number(e.target.value))}
                        />
                      </div>
                    </div>

                    <CheckboxField
                      id="wiz-dialogue-led"
                      checked={dialogueLed}
                      onCheckedChange={setDialogueLed}
                      label="Priorizar el diálogo hablado al montar"
                      description="Si alguien explica el producto a cámara, respetamos las frases completas antes de cortar."
                    />
                  </div>
                </div>
              ) : null}

              {/* STEP 5 */}
              {stepIndex === 4 ? (
                <div className="space-y-5">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Label htmlFor="wiz-hours">Horarios de apertura</Label>
                      <PendingToggle
                        fieldPath="contact.hours"
                        pending={pending}
                        onToggle={togglePending}
                      />
                    </div>
                    <Input
                      id="wiz-hours"
                      placeholder="Ej. Mar–Dom 13:00–16:00 y 19:30–23:30 · Lunes cerrado"
                      value={hours}
                      disabled={pending.has("contact.hours")}
                      onChange={(e) => setHours(e.target.value)}
                    />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Label htmlFor="wiz-phone">Teléfono</Label>
                        <PendingToggle
                          fieldPath="contact.phone"
                          pending={pending}
                          onToggle={togglePending}
                        />
                      </div>
                      <Input
                        id="wiz-phone"
                        placeholder="+34 910 555 014"
                        value={phone}
                        disabled={pending.has("contact.phone")}
                        onChange={(e) => setPhone(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Label htmlFor="wiz-email">Correo de contacto</Label>
                        <PendingToggle
                          fieldPath="contact.email"
                          pending={pending}
                          onToggle={togglePending}
                        />
                      </div>
                      <Input
                        id="wiz-email"
                        type="email"
                        placeholder="hola@tunegocio.com"
                        value={email}
                        disabled={pending.has("contact.email")}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Label htmlFor="wiz-web">Sitio web actual</Label>
                      <PendingToggle
                        fieldPath="contact.website"
                        pending={pending}
                        onToggle={togglePending}
                      />
                    </div>
                    <Input
                      id="wiz-web"
                      placeholder="https://tunegocio.com"
                      value={website}
                      disabled={pending.has("contact.website")}
                      onChange={(e) => setWebsite(e.target.value)}
                    />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2 pt-4 border-t border-border">
                    <div className="space-y-1.5">
                      <Label htmlFor="wiz-ig">Usuario de Instagram</Label>
                      <Input
                        id="wiz-ig"
                        placeholder="@tunegocio"
                        value={instagramHandle}
                        onChange={(e) => setInstagramHandle(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="wiz-tt">Usuario de TikTok</Label>
                      <Input
                        id="wiz-tt"
                        placeholder="@tunegocio"
                        value={tiktokHandle}
                        onChange={(e) => setTiktokHandle(e.target.value)}
                      />
                    </div>
                  </div>

                  {pending.size > 0 ? (
                    <div className="rounded-[var(--radius-md)] border border-[#e6c993] bg-warn-soft/75 p-4 text-xs text-ink space-y-1">
                      <p className="font-medium">
                        {pending.size} dato{pending.size === 1 ? "" : "s"} guardado
                        {pending.size === 1 ? "" : "s"} como pendiente
                        {pending.size === 1 ? "" : "s"}
                      </p>
                      <p className="text-ink-muted">
                        Puedes consultar y completar los campos pendientes en Configuración.
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Footer navigation */}
              <div className="flex items-center justify-between gap-3 pt-5 border-t border-border">
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  onClick={handleBack}
                  disabled={stepIndex === 0 || submitting}
                >
                  <ArrowLeft className="h-4 w-4" />
                  Anterior
                </Button>

                {stepIndex < STEPS.length - 1 ? (
                  <Button type="submit" variant="primary" size="md">
                    Siguiente
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                ) : (
                  <Button type="submit" variant="primary" size="md" disabled={submitting}>
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Creando negocio...</span>
                      </>
                    ) : (
                      "Crear negocio y entrar"
                    )}
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        </form>
      </main>
    </div>
  );
}
