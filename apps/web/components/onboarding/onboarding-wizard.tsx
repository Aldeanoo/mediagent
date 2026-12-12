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
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "cn";
import { SocialLinks, type Business } from "@mos/schemas";
import { api, ApiClientError, type CreateBusinessInput } from "@/lib/api";
import { isMockMode } from "@/lib/env";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";
import { PLATFORM_LABELS, slugify } from "@/lib/utils";
import { AiOnboardingPanel } from "./ai-onboarding-panel";
import {
  buildCreateBusinessFromDraft,
  buildOfferingText,
  type VerifiedOnboardingDraft,
} from "./research-types";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { CheckboxField, SelectField } from "@/components/ui/controls";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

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
  { id: "contact", title: "Contacto y redes", summary: "Datos públicos y perfiles sociales" },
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
    <Button
      type="button"
      size="xs"
      variant={isPending ? "outline" : "ghost"}
      onClick={() => onToggle(fieldPath)}
      aria-pressed={isPending}
      className={cn(
        "shrink-0",
        isPending
          ? "border-warning/40 bg-warning-soft text-warning-foreground hover:bg-warning-soft/80"
          : "border border-border bg-background text-muted-foreground hover:border-border-strong hover:text-foreground"
      )}
    >
      <Clock data-icon="inline-start" aria-hidden="true" />
      <span>{isPending ? "Pendiente (quitar)" : "Lo dejo pendiente"}</span>
    </Button>
  );
}

export function OnboardingWizard() {
  const router = useRouter();
  const mock = isMockMode();
  const nameInputRef = React.useRef<HTMLInputElement | null>(null);
  const [authReady, setAuthReady] = React.useState(() => mock);
  const [mode, setMode] = React.useState<"manual" | "ai">("manual");
  const [aiInitialDemo, setAiInitialDemo] = React.useState(false);
  const [stepIndex, setStepIndex] = React.useState(0);
  const submittingRef = React.useRef(false);
  const [authAttempt, retryAuth] = React.useReducer((count: number) => count + 1, 0);
  const [authError, setAuthError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [aiExampleFlag, setAiExampleFlag] = React.useState(false);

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
  const [newColor, setNewColor] = React.useState("#5A6B3A");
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

  // Step 5: Contact, hours & social links (all optional, skippable)
  const [phone, setPhone] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [website, setWebsite] = React.useState("");
  const [hours, setHours] = React.useState("");
  const [instagramHandle, setInstagramHandle] = React.useState("");
  const [tiktokHandle, setTiktokHandle] = React.useState("");
  const [youtubeHandle, setYoutubeHandle] = React.useState("");
  const [facebookHandle, setFacebookHandle] = React.useState("");
  const [xHandle, setXHandle] = React.useState("");
  const [linkedinHandle, setLinkedinHandle] = React.useState("");
  const [googleBusinessUrl, setGoogleBusinessUrl] = React.useState("");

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
      nameInputRef.current?.focus();
      return;
    }
    setStepIndex((idx) => Math.min(STEPS.length - 1, idx + 1));
  };

  const handleBack = () => {
    setError(null);
    setStepIndex((idx) => Math.max(0, idx - 1));
  };

  const handleConfirmAiDraft = async (draft: VerifiedOnboardingDraft) => {
    if (!authReady || submittingRef.current) return;
    setError(null);
    const built = buildCreateBusinessFromDraft(draft, mock);
    if ("error" in built) {
      setError(built.error);
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const created = await api.createBusiness(built.payload);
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

  const handleTransferAiDraftToWizard = (draft: VerifiedOnboardingDraft) => {
    setError(null);
    setAiExampleFlag(draft.isExample);
    setName(draft.name);
    setSector(draft.sector);
    setOffering(buildOfferingText(draft));
    setAudience(draft.audience);
    setCity(draft.city);
    setRegion(draft.region);
    setCountry(draft.country);
    setAddress(draft.address);
    setContentLang(draft.contentLanguage || "es");
    setGoals(draft.suggestedGoals);

    const detectedChannels: Channel[] = [];
    if (draft.instagram) detectedChannels.push("instagram");
    if (draft.tiktok) detectedChannels.push("tiktok");
    if (draft.facebook) detectedChannels.push("facebook");
    if (draft.youtube) detectedChannels.push("youtube");
    if (draft.website) detectedChannels.push("website");
    if (draft.googleBusiness) detectedChannels.push("google_business");
    if (detectedChannels.length > 0) setChannels(detectedChannels);

    setTone(draft.brandTone);
    setColors(draft.brandColors);
    if (draft.brandColors[0]) setActiveWordColor(draft.brandColors[0]);
    setPhone(draft.phone);
    setEmail(draft.email);
    setWebsite(draft.website);
    setHours(draft.hours);
    setInstagramHandle(draft.instagram);
    setTiktokHandle(draft.tiktok);
    setYoutubeHandle(draft.youtube);
    setFacebookHandle(draft.facebook);
    setXHandle(draft.x);
    setLinkedinHandle(draft.linkedin);
    setGoogleBusinessUrl(draft.googleBusiness);

    const nextPending = new Set<string>(["brand.logoPath"]);
    if (!draft.sector.trim()) nextPending.add("sector");
    if (!buildOfferingText(draft)) nextPending.add("offering");
    if (!draft.audience.trim()) nextPending.add("audience");
    if (!draft.address.trim()) nextPending.add("location.address");
    if (!draft.phone.trim()) nextPending.add("contact.phone");
    if (!draft.email.trim()) nextPending.add("contact.email");
    if (!draft.hours.trim()) nextPending.add("contact.hours");
    if (!draft.website.trim()) nextPending.add("contact.website");
    if (!draft.brandTone.trim()) nextPending.add("brand.tone");
    if (draft.brandColors.length === 0) nextPending.add("brand.colors");
    setPending(nextPending);

    setStepIndex(0);
    setMode("manual");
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

    const parsedSocialLinks = SocialLinks.safeParse({
      instagram: instagramHandle,
      tiktok: tiktokHandle,
      youtube: youtubeHandle,
      facebook: facebookHandle,
      x: xHandle,
      linkedin: linkedinHandle,
      googleBusiness: googleBusinessUrl,
      website: pending.has("contact.website") ? undefined : website,
    });
    if (!parsedSocialLinks.success) {
      const issue = parsedSocialLinks.error.issues[0];
      setError(issue?.message ?? "Revisa los enlaces de redes sociales (usa una URL https:// o un @usuario).");
      return;
    }

    const social: Record<string, string> = {};
    if (instagramHandle.trim()) social.instagram = instagramHandle.trim();
    if (tiktokHandle.trim()) social.tiktok = tiktokHandle.trim();
    if (youtubeHandle.trim()) social.youtube = youtubeHandle.trim();
    if (facebookHandle.trim()) social.facebook = facebookHandle.trim();
    if (xHandle.trim()) social.x = xHandle.trim();
    if (linkedinHandle.trim()) social.linkedin = linkedinHandle.trim();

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
        isExample: mock || aiExampleFlag,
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
        socialLinks: parsedSocialLinks.data,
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
  const progressValue = Math.round(((stepIndex + 1) / STEPS.length) * 100);

  if (!authReady) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background px-5 text-foreground">
        {authError ? (
          <Card className="w-full max-w-sm">
            <CardContent className="flex flex-col gap-4">
              <Alert variant="destructive" role="alert">
                <AlertCircle aria-hidden="true" />
                <AlertDescription>{authError}</AlertDescription>
              </Alert>
              <Button type="button" variant="outline" className="w-full" onClick={retryAuth}>
                Reintentar
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div role="status" className="flex items-center gap-2.5 text-sm text-muted-foreground">
            <Spinner className="text-primary" aria-hidden="true" />
            <span>Comprobando sesión…</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Saltar al contenido principal
      </a>
      <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-4 px-5 sm:px-8">
          <Link
            href="/app"
            translate="no"
            className="flex items-center gap-2.5 font-serif text-lg font-semibold tracking-tight text-foreground"
          >
            <span className="flex size-7 items-center justify-center rounded-sm bg-primary text-sm font-semibold text-primary-foreground">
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

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-7 px-5 py-8 sm:px-8 sm:py-12 outline-none"
      >
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="type-page-title text-foreground">
              Configura tu negocio
            </h1>
            {mode === "manual" ? (
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                Paso {stepIndex + 1} de {STEPS.length}
              </span>
            ) : (
              <Badge variant="accent">Camino rápido con IA</Badge>
            )}
          </div>
          <p className="max-w-[62ch] text-sm leading-relaxed text-muted-foreground">
            {mode === "ai"
              ? "Habla o escribe sobre tu negocio y MiniMax M4 buscará tus datos públicos para proponerte una ficha revisable antes de guardar."
              : (
                <>
                  Cuéntanos lo esencial para que el agente edite, escriba y proponga campañas con tu voz.
                  Si algo no lo sabes ahora, pulsa{" "}
                  <strong className="font-medium text-foreground">Lo dejo pendiente</strong> para
                  completarlo más adelante.
                </>
              )}
          </p>
        </div>

        {mode === "ai" ? (
          <AiOnboardingPanel
            initialDemo={aiInitialDemo}
            submitting={submitting}
            submitError={error}
            onConfirmSave={handleConfirmAiDraft}
            onTransferToWizard={handleTransferAiDraftToWizard}
            onBackToManual={() => {
              setError(null);
              setAiInitialDemo(false);
              setMode("manual");
            }}
          />
        ) : (
          <>
            {/* Quick-start AI onboarding callout */}
            <Card className="border-primary/25 bg-primary-soft/45">
              <CardContent className="flex flex-col gap-4 py-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Sparkles className="size-4 text-primary" aria-hidden="true" />
                    <h2 className="text-base font-semibold text-foreground">Rellenar con IA</h2>
                    <Badge variant="accent">MiniMax M4</Badge>
                  </div>
                  <p className="max-w-[54ch] text-sm leading-relaxed text-muted-foreground">
                    ¿Sin ganas de rellenar campos uno a uno? Háblanos de tu negocio o pega tu perfil de Google Business y lo investigamos por ti antes de guardar.
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setAiInitialDemo(false);
                      setMode("ai");
                    }}
                  >
                    <Sparkles data-icon="inline-start" aria-hidden="true" />
                    Rellenar con IA
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setError(null);
                      setAiInitialDemo(true);
                      setMode("ai");
                    }}
                  >
                    Probar ejemplo
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* Mobile compact progress rail */}
        <div className="flex flex-col gap-2 sm:hidden" aria-label="Progreso de configuración">
          <Progress value={progressValue} aria-label={`Progreso: ${progressValue}%`} />
          <p className="text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{currentStep.title}</span> —{" "}
            {currentStep.summary}
          </p>
        </div>

        {/* Desktop 5-step architectural stepper */}
        <ol
          className="hidden gap-2 sm:grid sm:grid-cols-5"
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
                  aria-current={active ? "step" : undefined}
                  onClick={() => {
                    if (idx <= stepIndex || canContinueStep()) setStepIndex(idx);
                  }}
                  className={cn(
                    "flex w-full cursor-pointer flex-col gap-1 rounded-lg border px-3 py-2.5 text-left transition-[background-color,border-color,color] duration-150 ease-[var(--ease-out)] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50",
                    active
                      ? "border-primary bg-card shadow-xs"
                      : done
                        ? "border-success/35 bg-success-soft/65 hover:bg-success-soft"
                        : "border-border bg-muted/50 text-muted-foreground hover:border-border-strong hover:bg-muted"
                  )}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={cn(
                        "font-mono text-xs tabular-nums",
                        active
                          ? "font-medium text-primary"
                          : done
                            ? "text-success"
                            : "text-muted-foreground"
                      )}
                    >
                      0{idx + 1}
                    </span>
                    {done ? <Check aria-hidden="true" className="size-3.5 text-success" /> : null}
                  </div>
                  <span className="truncate text-xs font-medium text-foreground">
                    {step.title}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>

        <form onSubmit={handleFinish} noValidate>
          <Card className="gap-6">
            <CardHeader className="border-b border-border pb-5">
              <CardTitle className="text-xl">{currentStep.title}</CardTitle>
              <CardDescription>{currentStep.summary}</CardDescription>
            </CardHeader>

            <CardContent className="flex flex-col gap-6">
              {error ? (
                <Alert variant="destructive" role="alert" aria-live="assertive">
                  <AlertCircle aria-hidden="true" />
                  <AlertDescription>{error}</AlertDescription>
                </Alert>
              ) : null}

              {/* STEP 1 */}
              {stepIndex === 0 ? (
                <FieldGroup className="gap-5">
                  <Field data-invalid={Boolean(error && name.trim().length < 2) || undefined}>
                    <FieldLabel htmlFor="wiz-name">Nombre del negocio *</FieldLabel>
                    <Input
                      ref={nameInputRef}
                      id="wiz-name"
                      name="businessName"
                      autoComplete="organization"
                      placeholder="Ej. Pizzeria Fuoco Lento…"
                      value={name}
                      aria-invalid={Boolean(error && name.trim().length < 2)}
                      onChange={(e) => setName(e.target.value)}
                      required
                    />
                    <FieldDescription className="min-h-5 text-xs">
                      {name.trim() ? (
                        <>
                          Carpeta del espacio:{" "}
                          <code translate="no" className="font-mono text-foreground">
                            workspaces/{slugify(name)}
                          </code>
                        </>
                      ) : (
                        "Usa el nombre comercial tal como aparece en tu local o redes."
                      )}
                    </FieldDescription>
                  </Field>

                  <Field data-disabled={pending.has("sector") || undefined}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <FieldLabel htmlFor="wiz-sector">Sector</FieldLabel>
                      <PendingToggle
                        fieldPath="sector"
                        pending={pending}
                        onToggle={togglePending}
                      />
                    </div>
                    <Input
                      id="wiz-sector"
                      name="sector"
                      autoComplete="off"
                      placeholder="Ej. Pizzería artesanal, panadería de masa madre…"
                      value={sector}
                      disabled={pending.has("sector")}
                      onChange={(e) => setSector(e.target.value)}
                    />
                  </Field>

                  <Field data-disabled={pending.has("offering") || undefined}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <FieldLabel htmlFor="wiz-offering">
                        ¿Qué vendes y qué te hace especial?
                      </FieldLabel>
                      <PendingToggle
                        fieldPath="offering"
                        pending={pending}
                        onToggle={togglePending}
                      />
                    </div>
                    <Textarea
                      id="wiz-offering"
                      name="offering"
                      placeholder="Describe tus productos o servicios principales tal como se lo explicarías a un cliente…"
                      value={offering}
                      disabled={pending.has("offering")}
                      onChange={(e) => setOffering(e.target.value)}
                    />
                  </Field>

                  <Field data-disabled={pending.has("audience") || undefined}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <FieldLabel htmlFor="wiz-audience">¿Quién es tu público?</FieldLabel>
                      <PendingToggle
                        fieldPath="audience"
                        pending={pending}
                        onToggle={togglePending}
                      />
                    </div>
                    <Textarea
                      id="wiz-audience"
                      name="audience"
                      placeholder="Ej. Vecinos del barrio, parejas entre semana, familias de fin de semana…"
                      value={audience}
                      disabled={pending.has("audience")}
                      onChange={(e) => setAudience(e.target.value)}
                    />
                  </Field>

                  <Separator />

                  <FieldSet className="gap-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <FieldLegend variant="label" className="mb-0">
                        Ubicación
                      </FieldLegend>
                      <PendingToggle
                        fieldPath="location.address"
                        pending={pending}
                        onToggle={togglePending}
                      />
                    </div>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <Field>
                        <FieldLabel htmlFor="wiz-city">Ciudad</FieldLabel>
                        <Input
                          id="wiz-city"
                          name="city"
                          autoComplete="address-level2"
                          placeholder="Madrid…"
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="wiz-region">Región / Provincia</FieldLabel>
                        <Input
                          id="wiz-region"
                          name="region"
                          autoComplete="address-level1"
                          placeholder="Comunidad de Madrid…"
                          value={region}
                          onChange={(e) => setRegion(e.target.value)}
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="wiz-country">País</FieldLabel>
                        <Input
                          id="wiz-country"
                          name="country"
                          autoComplete="country-name"
                          placeholder="España…"
                          value={country}
                          onChange={(e) => setCountry(e.target.value)}
                        />
                      </Field>
                    </div>
                    <Field data-disabled={pending.has("location.address") || undefined}>
                      <FieldLabel htmlFor="wiz-address">Dirección del local</FieldLabel>
                      <Input
                        id="wiz-address"
                        name="streetAddress"
                        autoComplete="street-address"
                        placeholder="Calle del Horno Antiguo…"
                        value={address}
                        disabled={pending.has("location.address")}
                        onChange={(e) => setAddress(e.target.value)}
                      />
                    </Field>
                  </FieldSet>
                </FieldGroup>
              ) : null}

              {/* STEP 2 */}
              {stepIndex === 1 ? (
                <FieldGroup className="gap-6">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field>
                      <FieldLabel htmlFor="wiz-ui-lang">
                        Idioma de la aplicación e informes
                      </FieldLabel>
                      <SelectField
                        id="wiz-ui-lang"
                        value={uiLang}
                        onValueChange={setUiLang}
                        options={LANGUAGE_OPTIONS}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor="wiz-content-lang">
                        Idioma de tus subtítulos y textos publicados
                      </FieldLabel>
                      <SelectField
                        id="wiz-content-lang"
                        value={contentLang}
                        onValueChange={setContentLang}
                        options={LANGUAGE_OPTIONS}
                      />
                      <FieldDescription className="text-xs">
                        Si hablas en italiano en cámara pero gestionas la app en español, elige
                        Italiano aquí.
                      </FieldDescription>
                    </Field>
                  </div>

                  <Field>
                    <FieldLabel htmlFor="wiz-goal">Objetivos de marketing</FieldLabel>
                    <div className="flex items-center gap-2">
                      <Input
                        id="wiz-goal"
                        name="goal"
                        autoComplete="off"
                        placeholder="Ej. Llenar cenas de martes a jueves…"
                        value={goalInput}
                        onChange={(e) => setGoalInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addGoal();
                          }
                        }}
                      />
                      <Button type="button" variant="secondary" onClick={addGoal}>
                        <Plus data-icon="inline-start" aria-hidden="true" />
                        Añadir
                      </Button>
                    </div>
                    {goals.length > 0 ? (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {goals.map((g) => (
                          <Badge key={g} variant="secondary" className="gap-1.5 py-1 pl-3 pr-1.5">
                            <span>{g}</span>
                            <button
                              type="button"
                              aria-label={`Quitar objetivo ${g}`}
                              onClick={() => setGoals((prev) => prev.filter((item) => item !== g))}
                              className="inline-flex size-4 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
                            >
                              <X aria-hidden="true" className="size-3" />
                            </button>
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                  </Field>

                  <FieldSet className="gap-2.5">
                    <FieldLegend variant="label" className="mb-2.5">
                      Canales donde quieres publicar
                    </FieldLegend>
                    <ToggleGroup
                      type="multiple"
                      value={channels}
                      onValueChange={(next) => setChannels(next as Channel[])}
                      spacing={2}
                      className="grid w-full grid-cols-2 gap-2.5 sm:grid-cols-3"
                    >
                      {ALL_CHANNELS.map((ch) => {
                        const selected = channels.includes(ch);
                        return (
                          <ToggleGroupItem
                            key={ch}
                            value={ch}
                            variant="outline"
                            className="flex h-9 w-full justify-between rounded-md border-border bg-card px-3 text-sm font-medium text-muted-foreground hover:border-border-strong hover:bg-accent hover:text-foreground data-[state=on]:border-primary data-[state=on]:bg-primary-soft data-[state=on]:text-primary"
                          >
                            <span className="truncate">{PLATFORM_LABELS[ch] ?? ch}</span>
                            {selected ? <Check aria-hidden="true" className="size-4 shrink-0" /> : null}
                          </ToggleGroupItem>
                        );
                      })}
                    </ToggleGroup>
                  </FieldSet>
                </FieldGroup>
              ) : null}

              {/* STEP 3 */}
              {stepIndex === 2 ? (
                <FieldGroup className="gap-6">
                  <Field data-disabled={pending.has("brand.tone") || undefined}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <FieldLabel htmlFor="wiz-tone">Tono de voz</FieldLabel>
                      <PendingToggle
                        fieldPath="brand.tone"
                        pending={pending}
                        onToggle={togglePending}
                      />
                    </div>
                    <Textarea
                      id="wiz-tone"
                      name="tone"
                      placeholder="Ej. Cercano, orgulloso del oficio y sin frases vacías de marketing…"
                      value={tone}
                      disabled={pending.has("brand.tone")}
                      onChange={(e) => setTone(e.target.value)}
                    />
                  </Field>

                  <FieldSet className="gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <FieldLegend variant="label" className="mb-0">
                        Colores de marca
                      </FieldLegend>
                      <PendingToggle
                        fieldPath="brand.colors"
                        pending={pending}
                        onToggle={togglePending}
                      />
                    </div>
                    {!pending.has("brand.colors") ? (
                      <div className="flex flex-col gap-3">
                        {colors.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-2">
                            {colors.map((hex) => (
                              <Badge
                                key={hex}
                                variant="outline"
                                className="gap-2 rounded-md py-1 pl-2 pr-1.5 font-mono"
                              >
                                <span
                                  aria-hidden="true"
                                  className="size-3.5 rounded-[3px] border border-border"
                                  style={{ backgroundColor: hex }}
                                />
                                <span>{hex}</span>
                                <button
                                  type="button"
                                  aria-label={`Quitar color ${hex}`}
                                  onClick={() =>
                                    setColors((prev) => prev.filter((item) => item !== hex))
                                  }
                                  className="inline-flex size-4 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
                                >
                                  <X aria-hidden="true" className="size-3" />
                                </button>
                              </Badge>
                            ))}
                          </div>
                        ) : null}
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="color"
                            aria-label="Elegir color de marca"
                            value={newColor}
                            onChange={(e) => setNewColor(e.target.value)}
                            className="h-9 w-11 cursor-pointer rounded-md border border-input bg-card p-1"
                          />
                          <Input
                            aria-label="Código hexadecimal del color"
                            spellCheck={false}
                            value={newColor}
                            onChange={(e) => setNewColor(e.target.value)}
                            className="w-32 font-mono"
                          />
                          <Button type="button" variant="secondary" onClick={addColor}>
                            Añadir color
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </FieldSet>

                  <Alert variant="default" role="status">
                    <AlertTitle className="flex flex-wrap items-center justify-between gap-2">
                      <span>Logotipo</span>
                      <Badge variant="warning">Pendiente para después</Badge>
                    </AlertTitle>
                    <AlertDescription className="text-xs">
                      <span>
                        Podrás subir el logotipo en alta resolución desde Configuración o en{" "}
                        <code translate="no" className="font-mono text-foreground">
                          brand/logo.png
                        </code>
                        .
                      </span>
                    </AlertDescription>
                  </Alert>

                  <Separator />

                  <FieldSet className="gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-col gap-0.5">
                        <FieldLegend variant="label" className="mb-0">
                          Protagonistas en cámara
                        </FieldLegend>
                        <FieldDescription className="text-xs">
                          ¿Quién sale normalmente en tus vídeos y quién debería aparecer siempre?
                        </FieldDescription>
                      </div>
                      <PendingToggle
                        fieldPath="brand.protagonists"
                        pending={pending}
                        onToggle={togglePending}
                      />
                    </div>

                    {!pending.has("brand.protagonists") ? (
                      <div className="flex flex-col gap-3">
                        {protagonists.map((person, idx) => (
                          <div
                            key={idx}
                            className="flex flex-col gap-3 rounded-lg border border-border bg-background/75 p-4"
                          >
                            <div className="grid gap-3 sm:grid-cols-2">
                              <Field>
                                <FieldLabel htmlFor={`prot-name-${idx}`}>Nombre</FieldLabel>
                                <Input
                                  id={`prot-name-${idx}`}
                                  autoComplete="off"
                                  placeholder="Ej. Matteo Rossi…"
                                  value={person.name}
                                  onChange={(e) =>
                                    setProtagonists((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, name: e.target.value } : item
                                      )
                                    )
                                  }
                                />
                              </Field>
                              <Field>
                                <FieldLabel htmlFor={`prot-role-${idx}`}>Rol</FieldLabel>
                                <Input
                                  id={`prot-role-${idx}`}
                                  autoComplete="off"
                                  placeholder="Ej. Pizzaiolo y fundador…"
                                  value={person.role}
                                  onChange={(e) =>
                                    setProtagonists((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, role: e.target.value } : item
                                      )
                                    )
                                  }
                                />
                              </Field>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <label
                                htmlFor={`prot-must-${idx}`}
                                className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground"
                              >
                                <Checkbox
                                  id={`prot-must-${idx}`}
                                  checked={person.mustAppear}
                                  onCheckedChange={(checked) =>
                                    setProtagonists((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? { ...item, mustAppear: checked === true }
                                          : item
                                      )
                                    )
                                  }
                                />
                                <span>Debe aparecer siempre en cámara</span>
                              </label>
                              {protagonists.length > 1 ? (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="ghost"
                                  onClick={() =>
                                    setProtagonists((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="text-muted-foreground hover:text-destructive"
                                >
                                  <Trash2 data-icon="inline-start" aria-hidden="true" />
                                  Quitar
                                </Button>
                              ) : null}
                            </div>
                          </div>
                        ))}
                        <div>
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
                            <Plus data-icon="inline-start" aria-hidden="true" />
                            Añadir protagonista
                          </Button>
                        </div>
                      </div>
                    ) : null}
                  </FieldSet>
                </FieldGroup>
              ) : null}

              {/* STEP 4 */}
              {stepIndex === 3 ? (
                <FieldGroup className="gap-5">
                  {/* Subtitles */}
                  <div className="flex flex-col gap-4 rounded-lg border border-border bg-background/75 p-4">
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex flex-col gap-0.5">
                        <p className="text-sm font-medium text-foreground">Subtítulos en reels</p>
                        <p className="text-xs text-muted-foreground">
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
                      <>
                        <Separator />
                        <div className="grid gap-4 sm:grid-cols-3">
                          <Field>
                            <FieldLabel htmlFor="wiz-sub-style">Estilo</FieldLabel>
                            <SelectField
                              id="wiz-sub-style"
                              value={subtitlesStyle}
                              onValueChange={(v) =>
                                setSubtitlesStyle(v as "karaoke" | "static" | "none")
                              }
                              options={[
                                { value: "karaoke", label: "Karaoke por palabra" },
                                { value: "static", label: "Estático por frase" },
                              ]}
                            />
                          </Field>
                          <Field>
                            <FieldLabel htmlFor="wiz-sub-pos">Posición</FieldLabel>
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
                          </Field>
                          <Field>
                            <FieldLabel htmlFor="wiz-sub-color">Color palabra activa</FieldLabel>
                            <div className="flex items-center gap-2">
                              <input
                                id="wiz-sub-color"
                                type="color"
                                value={activeWordColor}
                                onChange={(e) => setActiveWordColor(e.target.value)}
                                className="h-9 w-11 shrink-0 cursor-pointer rounded-md border border-input bg-card p-1"
                              />
                              <Input
                                aria-label="Color hexadecimal de palabra activa"
                                spellCheck={false}
                                value={activeWordColor}
                                onChange={(e) => setActiveWordColor(e.target.value)}
                                className="font-mono"
                              />
                            </div>
                          </Field>
                        </div>
                      </>
                    ) : null}
                  </div>

                  {/* Closing card */}
                  <div className="flex flex-col gap-3 rounded-lg border border-border bg-background/75 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-col gap-0.5">
                        <p className="text-sm font-medium text-foreground">Cierre de marca</p>
                        <p className="text-xs text-muted-foreground">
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
                      <>
                        <Separator />
                        <Field className="max-w-xs">
                          <FieldLabel htmlFor="wiz-closing-sec">Duración (segundos)</FieldLabel>
                          <Input
                            id="wiz-closing-sec"
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={10}
                            value={closingDuration}
                            onChange={(e) => setClosingDuration(Number(e.target.value))}
                            className="tabular-nums"
                          />
                        </Field>
                      </>
                    ) : null}
                  </div>

                  {/* Music */}
                  <div className="flex flex-col gap-3 rounded-lg border border-border bg-background/75 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-col gap-0.5">
                        <p className="text-sm font-medium text-foreground">Música de fondo</p>
                        <p className="text-xs text-muted-foreground">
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
                      <>
                        <Separator />
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Field>
                            <FieldLabel htmlFor="wiz-music-src">Fuente de música</FieldLabel>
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
                          </Field>
                          <Field>
                            <FieldLabel htmlFor="wiz-music-mood">
                              Estilo / ambiente musical
                            </FieldLabel>
                            <Input
                              id="wiz-music-mood"
                              autoComplete="off"
                              placeholder="Ej. Acústica italiana suave, jazz de barrio…"
                              value={musicMood}
                              onChange={(e) => setMusicMood(e.target.value)}
                            />
                          </Field>
                        </div>
                      </>
                    ) : null}
                  </div>

                  {/* Pace & hook */}
                  <FieldSet className="gap-4 pt-1">
                    <FieldLegend variant="label" className="mb-3">
                      Ritmo, gancho y acabado
                    </FieldLegend>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field>
                        <FieldLabel htmlFor="wiz-format">Formato predeterminado</FieldLabel>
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
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="wiz-color-prof">Perfil de color</FieldLabel>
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
                      </Field>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-3">
                      <Field>
                        <FieldLabel htmlFor="wiz-hook">Gancho inicial (seg.)</FieldLabel>
                        <Input
                          id="wiz-hook"
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={10}
                          value={hookSeconds}
                          onChange={(e) => setHookSeconds(Number(e.target.value))}
                          className="tabular-nums"
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="wiz-shot-min">Cambio de plano mín. (s)</FieldLabel>
                        <Input
                          id="wiz-shot-min"
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={15}
                          value={shotMin}
                          onChange={(e) => setShotMin(Number(e.target.value))}
                          className="tabular-nums"
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="wiz-shot-max">Cambio de plano máx. (s)</FieldLabel>
                        <Input
                          id="wiz-shot-max"
                          type="number"
                          inputMode="numeric"
                          min={1}
                          max={20}
                          value={shotMax}
                          onChange={(e) => setShotMax(Number(e.target.value))}
                          className="tabular-nums"
                        />
                      </Field>
                    </div>

                    <CheckboxField
                      id="wiz-dialogue-led"
                      checked={dialogueLed}
                      onCheckedChange={setDialogueLed}
                      label="Priorizar el diálogo hablado al montar"
                      description="Si alguien explica el producto a cámara, respetamos las frases completas antes de cortar."
                    />
                  </FieldSet>
                </FieldGroup>
              ) : null}

              {/* STEP 5 */}
              {stepIndex === 4 ? (
                <FieldGroup className="gap-5">
                  <Field data-disabled={pending.has("contact.hours") || undefined}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <FieldLabel htmlFor="wiz-hours">Horarios de apertura</FieldLabel>
                      <PendingToggle
                        fieldPath="contact.hours"
                        pending={pending}
                        onToggle={togglePending}
                      />
                    </div>
                    <Input
                      id="wiz-hours"
                      name="hours"
                      autoComplete="off"
                      placeholder="Ej. Mar–Dom 13:00–16:00 y 19:30–23:30…"
                      value={hours}
                      disabled={pending.has("contact.hours")}
                      onChange={(e) => setHours(e.target.value)}
                    />
                  </Field>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field data-disabled={pending.has("contact.phone") || undefined}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <FieldLabel htmlFor="wiz-phone">Teléfono</FieldLabel>
                        <PendingToggle
                          fieldPath="contact.phone"
                          pending={pending}
                          onToggle={togglePending}
                        />
                      </div>
                      <Input
                        id="wiz-phone"
                        name="tel"
                        type="tel"
                        autoComplete="tel"
                        placeholder="+34 910 000 000…"
                        value={phone}
                        disabled={pending.has("contact.phone")}
                        onChange={(e) => setPhone(e.target.value)}
                      />
                    </Field>
                    <Field data-disabled={pending.has("contact.email") || undefined}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <FieldLabel htmlFor="wiz-email">Correo de contacto</FieldLabel>
                        <PendingToggle
                          fieldPath="contact.email"
                          pending={pending}
                          onToggle={togglePending}
                        />
                      </div>
                      <Input
                        id="wiz-email"
                        name="contactEmail"
                        type="email"
                        autoComplete="email"
                        spellCheck={false}
                        placeholder="hola@tunegocio.example…"
                        value={email}
                        disabled={pending.has("contact.email")}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </Field>
                  </div>

                  <Field data-disabled={pending.has("contact.website") || undefined}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <FieldLabel htmlFor="wiz-web">Sitio web actual</FieldLabel>
                      <PendingToggle
                        fieldPath="contact.website"
                        pending={pending}
                        onToggle={togglePending}
                      />
                    </div>
                    <Input
                      id="wiz-web"
                      name="website"
                      type="url"
                      autoComplete="url"
                      spellCheck={false}
                      placeholder="https://tunegocio.example…"
                      value={website}
                      disabled={pending.has("contact.website")}
                      onChange={(e) => setWebsite(e.target.value)}
                    />
                  </Field>

                  <Separator />

                  <FieldSet className="gap-4">
                    <div className="flex flex-col gap-1">
                      <FieldLegend variant="label" className="mb-0">
                        Redes sociales del negocio{" "}
                        <span className="font-normal text-muted-foreground">(opcional)</span>
                      </FieldLegend>
                      <p className="text-xs text-muted-foreground">
                        Escribe un <code translate="no" className="font-mono">@usuario</code> o pega el enlace completo. Puedes saltarlo y editarlo luego en Analíticas o Configuración.
                      </p>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field>
                        <FieldLabel htmlFor="wiz-ig">Instagram</FieldLabel>
                        <Input
                          id="wiz-ig"
                          name="instagram"
                          autoComplete="off"
                          spellCheck={false}
                          placeholder="@tunegocio o https://instagram.com/…"
                          value={instagramHandle}
                          onChange={(e) => setInstagramHandle(e.target.value)}
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="wiz-tt">TikTok</FieldLabel>
                        <Input
                          id="wiz-tt"
                          name="tiktok"
                          autoComplete="off"
                          spellCheck={false}
                          placeholder="@tunegocio o https://tiktok.com/@…"
                          value={tiktokHandle}
                          onChange={(e) => setTiktokHandle(e.target.value)}
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="wiz-yt">YouTube</FieldLabel>
                        <Input
                          id="wiz-yt"
                          name="youtube"
                          autoComplete="off"
                          spellCheck={false}
                          placeholder="@tucanal o https://youtube.com/@…"
                          value={youtubeHandle}
                          onChange={(e) => setYoutubeHandle(e.target.value)}
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="wiz-fb">Facebook</FieldLabel>
                        <Input
                          id="wiz-fb"
                          name="facebook"
                          autoComplete="off"
                          spellCheck={false}
                          placeholder="@tupagina o https://facebook.com/…"
                          value={facebookHandle}
                          onChange={(e) => setFacebookHandle(e.target.value)}
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="wiz-x">X (Twitter)</FieldLabel>
                        <Input
                          id="wiz-x"
                          name="x"
                          autoComplete="off"
                          spellCheck={false}
                          placeholder="@tunegocio o https://x.com/…"
                          value={xHandle}
                          onChange={(e) => setXHandle(e.target.value)}
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor="wiz-li">LinkedIn</FieldLabel>
                        <Input
                          id="wiz-li"
                          name="linkedin"
                          autoComplete="off"
                          spellCheck={false}
                          placeholder="tu-empresa o https://linkedin.com/company/…"
                          value={linkedinHandle}
                          onChange={(e) => setLinkedinHandle(e.target.value)}
                        />
                      </Field>
                      <Field className="sm:col-span-2">
                        <FieldLabel htmlFor="wiz-gbp">Perfil de Empresa en Google</FieldLabel>
                        <Input
                          id="wiz-gbp"
                          name="googleBusiness"
                          type="url"
                          autoComplete="url"
                          spellCheck={false}
                          placeholder="https://maps.app.goo.gl/… o enlace de Google Maps"
                          value={googleBusinessUrl}
                          onChange={(e) => setGoogleBusinessUrl(e.target.value)}
                        />
                      </Field>
                    </div>
                  </FieldSet>

                  {pending.size > 0 ? (
                    <Alert variant="warning" role="status">
                      <Clock aria-hidden="true" />
                      <AlertTitle className="tabular-nums">
                        {pending.size} dato{pending.size === 1 ? "" : "s"} guardado
                        {pending.size === 1 ? "" : "s"} como pendiente
                        {pending.size === 1 ? "" : "s"}
                      </AlertTitle>
                      <AlertDescription className="text-xs">
                        Puedes consultar y completar los campos pendientes en Configuración.
                      </AlertDescription>
                    </Alert>
                  ) : null}
                </FieldGroup>
              ) : null}
            </CardContent>

            {/* Footer navigation */}
            <CardFooter className="justify-between border-t border-border pt-5">
              <Button
                type="button"
                variant="outline"
                onClick={handleBack}
                disabled={stepIndex === 0 || submitting}
              >
                <ArrowLeft data-icon="inline-start" aria-hidden="true" />
                Anterior
              </Button>

              {stepIndex < STEPS.length - 1 ? (
                <Button type="submit">
                  Siguiente
                  <ArrowRight data-icon="inline-end" aria-hidden="true" />
                </Button>
              ) : (
                <Button type="submit" disabled={submitting}>
                  {submitting ? (
                    <>
                      <Spinner data-icon="inline-start" aria-hidden="true" />
                      <span>Creando negocio…</span>
                    </>
                  ) : (
                    "Crear negocio y entrar"
                  )}
                </Button>
              )}
            </CardFooter>
          </Card>
        </form>
          </>
        )}
      </main>
    </div>
  );
}
