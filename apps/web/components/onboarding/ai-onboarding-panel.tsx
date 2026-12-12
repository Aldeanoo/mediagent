"use client";

import * as React from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ExternalLink,
  Globe,
  MapPin,
  Mic,
  MicOff,
  Pencil,
  Plus,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { cn } from "cn";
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
import { Textarea } from "@/components/ui/textarea";
import {
  OnboardingResearchError,
  profileToDraft,
  streamOnboardingResearch,
  type FieldConfidence,
  type FieldSuggestion,
  type OnboardingProgressEvent,
  type OnboardingResearchRequest,
  type OnboardingResearchResult,
  type ResearchCandidate,
  type ResearchedProfile,
  type ResearchSource,
  type VerifiedOnboardingDraft,
} from "./research-types";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly 0?: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionErrorEventLike {
  readonly error: string;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

const subscribeNoop = () => () => {};
const getClientSpeechSupport = () => Boolean(getSpeechRecognitionCtor());
const getServerSpeechSupport = () => false;

function isSafeHttpUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  return /^https?:\/\//i.test(url.trim());
}

const CONFIDENCE_META: Record<
  FieldConfidence,
  { label: string; variant: "success" | "warning" | "neutral" }
> = {
  high: { label: "Confianza alta", variant: "success" },
  medium: { label: "Confianza media", variant: "warning" },
  low: { label: "Confianza baja", variant: "neutral" },
};

const SEARCH_METHOD_LABELS: Record<OnboardingResearchResult["searchMethod"], string> = {
  minimax_web_search: "MiniMax M4 + búsqueda web",
  duckduckgo_html: "MiniMax M4 + búsqueda pública",
  urls_only: "MiniMax M4 + enlaces directos",
  demo: "Ejemplo ficticio",
  none: "MiniMax M4",
};

function ProvenanceTag({
  suggestion,
  edited,
  hasValue,
}: {
  suggestion: FieldSuggestion<unknown>;
  edited: boolean;
  hasValue: boolean;
}) {
  if (edited) {
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant="accent">Editado por ti</Badge>
      </div>
    );
  }
  if (!hasValue) {
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant="outline" className="text-muted-foreground">
          No encontrado
        </Badge>
      </div>
    );
  }
  const conf = suggestion.confidence ? CONFIDENCE_META[suggestion.confidence] : null;
  const label = suggestion.sourceLabel || "Fuente pública";

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      {isSafeHttpUrl(suggestion.sourceUrl) ? (
        <a
          href={suggestion.sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex max-w-56 items-center gap-1 rounded-full border border-border bg-secondary/70 px-2 py-0.5 text-xs font-medium text-foreground transition-colors hover:border-border-strong hover:bg-accent"
        >
          <span className="truncate">{label}</span>
          <ExternalLink className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
        </a>
      ) : (
        <span className="inline-flex items-center rounded-full border border-border bg-secondary/70 px-2 py-0.5 text-xs font-medium text-muted-foreground">
          {label}
        </span>
      )}
      {conf ? <Badge variant={conf.variant}>{conf.label}</Badge> : null}
    </div>
  );
}

function ReviewStringField({
  id,
  label,
  required,
  multiline,
  type = "text",
  placeholder,
  value,
  suggestion,
  edited,
  editing,
  onChange,
}: {
  id: string;
  label: string;
  required?: boolean;
  multiline?: boolean;
  type?: string;
  placeholder?: string;
  value: string;
  suggestion: FieldSuggestion<string>;
  edited: boolean;
  editing: boolean;
  onChange: (next: string) => void;
}) {
  const hasValue = value.trim().length > 0;
  return (
    <Field>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <FieldLabel htmlFor={id}>
          {label}
          {required ? " *" : ""}
        </FieldLabel>
        <ProvenanceTag suggestion={suggestion} edited={edited} hasValue={hasValue} />
      </div>
      {editing ? (
        multiline ? (
          <Textarea
            id={id}
            value={value}
            placeholder={placeholder}
            rows={3}
            onChange={(e) => onChange(e.target.value)}
          />
        ) : (
          <Input
            id={id}
            type={type}
            value={value}
            placeholder={placeholder}
            required={required}
            onChange={(e) => onChange(e.target.value)}
          />
        )
      ) : (
        <div
          className={cn(
            "min-h-9 rounded-md border px-3 py-2 text-sm leading-relaxed break-words",
            hasValue
              ? "border-border bg-background text-foreground"
              : "border-dashed border-border bg-muted/40 text-muted-foreground italic",
          )}
        >
          {hasValue ? value : "Vacío — no encontrado automáticamente"}
        </div>
      )}
    </Field>
  );
}

export interface AiOnboardingPanelProps {
  initialDemo?: boolean;
  submitting: boolean;
  submitError: string | null;
  onConfirmSave: (draft: VerifiedOnboardingDraft) => Promise<void> | void;
  onTransferToWizard: (draft: VerifiedOnboardingDraft) => void;
  onBackToManual: () => void;
}

export function AiOnboardingPanel({
  initialDemo = false,
  submitting,
  submitError,
  onConfirmSave,
  onTransferToWizard,
  onBackToManual,
}: AiOnboardingPanelProps) {
  const speechSupported = React.useSyncExternalStore(
    subscribeNoop,
    getClientSpeechSupport,
    getServerSpeechSupport,
  );

  // Intake fields
  const [description, setDescription] = React.useState("");
  const [city, setCity] = React.useState("");
  const [googleBusinessUrl, setGoogleBusinessUrl] = React.useState("");
  const [websiteUrl, setWebsiteUrl] = React.useState("");
  const [instagramUrl, setInstagramUrl] = React.useState("");
  const [tiktokUrl, setTiktokUrl] = React.useState("");
  const [facebookUrl, setFacebookUrl] = React.useState("");

  // Voice dictation state
  const recognitionRef = React.useRef<SpeechRecognitionLike | null>(null);
  const [listening, setListening] = React.useState(false);
  const [interimTranscript, setInterimTranscript] = React.useState("");
  const [voiceError, setVoiceError] = React.useState<string | null>(null);

  // Research streaming state
  const abortRef = React.useRef<AbortController | null>(null);
  const [phase, setPhase] = React.useState<"intake" | "researching" | "disambiguation" | "review">("intake");
  const [progress, setProgress] = React.useState<OnboardingProgressEvent | null>(null);
  const [liveSources, setLiveSources] = React.useState<ResearchSource[]>([]);
  const [researchError, setResearchError] = React.useState<{ code: string; message: string } | null>(null);
  const [result, setResult] = React.useState<OnboardingResearchResult | null>(null);

  // Disambiguation state
  const [selectedCandidateId, setSelectedCandidateId] = React.useState<string>("");

  // Verification / inline editing state
  const [draft, setDraft] = React.useState<VerifiedOnboardingDraft | null>(null);
  const [editing, setEditing] = React.useState(false);
  const [editedFields, setEditedFields] = React.useState<Set<string>>(() => new Set());
  const [serviceInput, setServiceInput] = React.useState("");
  const [goalInput, setGoalInput] = React.useState("");
  const [colorInput, setColorInput] = React.useState("#B83823");
  const [localError, setLocalError] = React.useState<string | null>(null);

  React.useEffect(() => {
    return () => {
      recognitionRef.current?.abort();
      abortRef.current?.abort();
    };
  }, []);

  const stopVoice = React.useCallback(() => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setListening(false);
    setInterimTranscript("");
  }, []);

  const toggleVoice = () => {
    setVoiceError(null);
    if (listening) {
      stopVoice();
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceError("Tu navegador no admite dictado por voz. Escribe la descripción de tu negocio.");
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = "es-ES";
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (event) => {
        let finalText = "";
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const item = event.results[i];
          const text = item?.[0]?.transcript ?? "";
          if (item?.isFinal) finalText += text + " ";
          else interim += text;
        }
        if (finalText.trim()) {
          setDescription((prev) => (prev.trim() ? `${prev.trim()} ${finalText.trim()}` : finalText.trim()));
        }
        setInterimTranscript(interim.trim());
      };
      rec.onerror = (event) => {
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          setVoiceError("No se concedió permiso al micrófono. Puedes escribir directamente.");
        } else if (event.error !== "aborted" && event.error !== "no-speech") {
          setVoiceError("No se pudo transcribir el audio. Inténtalo de nuevo o escribe el texto.");
        }
        setListening(false);
        setInterimTranscript("");
      };
      rec.onend = () => {
        setListening(false);
        setInterimTranscript("");
        recognitionRef.current = null;
      };
      recognitionRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      setVoiceError("No se pudo iniciar el dictado por voz en este navegador.");
      setListening(false);
    }
  };

  const runResearch = React.useCallback(async (requestPayload: OnboardingResearchRequest) => {
    stopVoice();
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setResearchError(null);
    setLocalError(null);
    setLiveSources([]);
    setProgress({
      step: "extracting_intent",
      label: requestPayload.demo ? "Cargando ejemplo ficticio…" : "Iniciando investigación con MiniMax M4…",
      progress: 8,
    });
    setPhase("researching");

    try {
      const res = await streamOnboardingResearch(requestPayload, {
        signal: controller.signal,
        onProgress: (ev) => setProgress(ev),
        onSource: (src) => setLiveSources((prev) => [...prev, src]),
      });

      setResult(res);
      if (res.status === "needs_disambiguation" && res.candidates.length >= 2) {
        setSelectedCandidateId(res.candidates[0]?.id ?? "");
        setPhase("disambiguation");
        return;
      }

      setDraft(profileToDraft(res.profile, res.isExample));
      setEditedFields(new Set());
      setEditing(res.status === "not_found");
      setPhase("review");
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        setPhase("intake");
        return;
      }
      if (err instanceof OnboardingResearchError) {
        setResearchError({ code: err.code, message: err.message });
      } else {
        setResearchError({
          code: "unknown",
          message: "No se pudo completar la investigación. Inténtalo de nuevo o rellena el formulario manualmente.",
        });
      }
      setPhase("intake");
    }
  }, [stopVoice]);

  React.useEffect(() => {
    if (!initialDemo) return;
    let active = true;
    const timer = window.setTimeout(() => {
      if (active) void runResearch({ demo: true });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [initialDemo, runResearch]);

  const handleStartResearch = (e: React.FormEvent) => {
    e.preventDefault();
    const hasInput =
      description.trim().length >= 3
      || googleBusinessUrl.trim().length > 0
      || websiteUrl.trim().length > 0
      || instagramUrl.trim().length > 0
      || tiktokUrl.trim().length > 0
      || facebookUrl.trim().length > 0;

    if (!hasInput) {
      setResearchError({
        code: "empty_input",
        message: "Cuéntanos en una frase sobre tu negocio o pega un enlace (por ejemplo tu ficha de Google Business o tu web).",
      });
      return;
    }

    void runResearch({
      description: description.trim() || undefined,
      city: city.trim() || undefined,
      googleBusinessUrl: googleBusinessUrl.trim() || undefined,
      websiteUrl: websiteUrl.trim() || undefined,
      instagramUrl: instagramUrl.trim() || undefined,
      tiktokUrl: tiktokUrl.trim() || undefined,
      facebookUrl: facebookUrl.trim() || undefined,
    });
  };

  const handleSelectCandidate = (candidate: ResearchCandidate) => {
    void runResearch({
      description: description.trim() || undefined,
      city: candidate.city || city.trim() || undefined,
      googleBusinessUrl: googleBusinessUrl.trim() || undefined,
      websiteUrl: websiteUrl.trim() || undefined,
      instagramUrl: instagramUrl.trim() || undefined,
      tiktokUrl: tiktokUrl.trim() || undefined,
      facebookUrl: facebookUrl.trim() || undefined,
      selectedCandidate: {
        name: candidate.name,
        city: candidate.city,
        address: candidate.address,
        sector: candidate.sector,
        url: candidate.url,
        snippet: candidate.snippet,
      },
    });
  };

  const handleSkipDisambiguation = () => {
    void runResearch({
      description: description.trim() || undefined,
      city: city.trim() || undefined,
      googleBusinessUrl: googleBusinessUrl.trim() || undefined,
      websiteUrl: websiteUrl.trim() || undefined,
      instagramUrl: instagramUrl.trim() || undefined,
      tiktokUrl: tiktokUrl.trim() || undefined,
      facebookUrl: facebookUrl.trim() || undefined,
      skipDisambiguation: true,
    });
  };

  const updateDraftField = <K extends keyof VerifiedOnboardingDraft>(
    key: K,
    value: VerifiedOnboardingDraft[K],
  ) => {
    setDraft((prev) => (prev ? { ...prev, [key]: value } : prev));
    setEditedFields((prev) => {
      const next = new Set(prev);
      next.add(String(key));
      return next;
    });
  };

  const handleConfirm = async () => {
    if (!draft) return;
    setLocalError(null);
    if (draft.name.trim().length < 2) {
      setEditing(true);
      setLocalError("Añade al menos el nombre del negocio (mínimo 2 caracteres) antes de guardar.");
      return;
    }
    await onConfirmSave(draft);
  };

  // --- STATE 1: INTAKE ---
  if (phase === "intake") {
    return (
      <Card className="gap-6">
        <CardHeader className="border-b border-border pb-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="size-4 text-primary" aria-hidden="true" />
              <CardTitle className="text-xl">Rellenar con IA</CardTitle>
            </div>
            <Badge variant="accent">MiniMax M4</Badge>
          </div>
          <CardDescription>
            Cuéntanos con tus palabras qué haces o pega tu ficha de Google Business. Investigamos tus datos públicos y te los enseñamos para confirmar antes de guardar nada.
          </CardDescription>
        </CardHeader>

        <form onSubmit={handleStartResearch} noValidate>
          <CardContent className="flex flex-col gap-6">
            {researchError ? (
              <Alert variant="destructive" role="alert" aria-live="assertive">
                <AlertCircle aria-hidden="true" />
                <AlertTitle>No se pudo completar la investigación</AlertTitle>
                <AlertDescription className="flex flex-col gap-3">
                  <span>{researchError.message}</span>
                  {researchError.code === "minimax_unavailable" || researchError.code === "network_error" ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void runResearch({ demo: true })}
                      >
                        Probar ejemplo «La Fonda de Mario»
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={onBackToManual}>
                        Rellenar manualmente
                      </Button>
                    </div>
                  ) : null}
                </AlertDescription>
              </Alert>
            ) : null}

            <FieldGroup className="gap-5">
              <Field>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <FieldLabel htmlFor="ai-description">Háblame de tu negocio</FieldLabel>
                  {speechSupported ? (
                    <Button
                      type="button"
                      size="xs"
                      variant={listening ? "destructive" : "outline"}
                      aria-pressed={listening}
                      onClick={toggleVoice}
                    >
                      {listening ? (
                        <>
                          <MicOff data-icon="inline-start" aria-hidden="true" />
                          <span>Detener dictado</span>
                        </>
                      ) : (
                        <>
                          <Mic data-icon="inline-start" aria-hidden="true" />
                          <span>Dictar por voz</span>
                        </>
                      )}
                    </Button>
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      Dictado por voz disponible en navegadores compatibles
                    </span>
                  )}
                </div>
                <Textarea
                  id="ai-description"
                  name="businessDescription"
                  rows={4}
                  maxLength={4000}
                  placeholder="Ej. Tengo un restaurante en Madrid que se llama La Fonda de Mario, hacemos cocina tradicional a la brasa y menús de cuchara…"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span role="status" aria-live="polite">
                    {listening
                      ? interimTranscript
                        ? `Escuchando: «${interimTranscript}»`
                        : "Escuchando… habla con naturalidad sobre tu negocio."
                      : "Basta con el nombre, ciudad o una frase rápida."}
                  </span>
                  <span className="font-mono tabular-nums">{description.length} / 4000</span>
                </div>
                {voiceError ? (
                  <p role="alert" className="text-xs text-destructive">
                    {voiceError}
                  </p>
                ) : null}
              </Field>

              <Separator />

              <FieldSet className="gap-4">
                <div className="flex flex-col gap-1">
                  <FieldLegend variant="label" className="mb-0">
                    Enlaces públicos y ciudad{" "}
                    <span className="font-normal text-muted-foreground">(opcionales)</span>
                  </FieldLegend>
                  <p className="text-xs text-muted-foreground">
                    Si pegas tu perfil de Google Business o tu web, extraemos dirección, horarios, teléfono, carta/servicios y redes con mayor precisión.
                  </p>
                </div>

                <Field>
                  <FieldLabel htmlFor="ai-gbp">
                    <MapPin className="inline size-3.5 text-primary" aria-hidden="true" />{" "}
                    Perfil de Google Business / Google Maps
                  </FieldLabel>
                  <Input
                    id="ai-gbp"
                    type="url"
                    spellCheck={false}
                    placeholder="https://maps.app.goo.gl/… o enlace de Google Maps"
                    value={googleBusinessUrl}
                    onChange={(e) => setGoogleBusinessUrl(e.target.value)}
                  />
                </Field>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field>
                    <FieldLabel htmlFor="ai-website">
                      <Globe className="inline size-3.5 text-muted-foreground" aria-hidden="true" />{" "}
                      Sitio web
                    </FieldLabel>
                    <Input
                      id="ai-website"
                      type="url"
                      spellCheck={false}
                      placeholder="https://tunegocio.com"
                      value={websiteUrl}
                      onChange={(e) => setWebsiteUrl(e.target.value)}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="ai-city">Ciudad</FieldLabel>
                    <Input
                      id="ai-city"
                      placeholder="Ej. Madrid, Valencia, Sevilla…"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                    />
                  </Field>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <Field>
                    <FieldLabel htmlFor="ai-instagram">Instagram</FieldLabel>
                    <Input
                      id="ai-instagram"
                      spellCheck={false}
                      placeholder="@tunegocio o URL"
                      value={instagramUrl}
                      onChange={(e) => setInstagramUrl(e.target.value)}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="ai-tiktok">TikTok</FieldLabel>
                    <Input
                      id="ai-tiktok"
                      spellCheck={false}
                      placeholder="@tunegocio o URL"
                      value={tiktokUrl}
                      onChange={(e) => setTiktokUrl(e.target.value)}
                    />
                  </Field>
                  <Field>
                    <FieldLabel htmlFor="ai-facebook">Facebook</FieldLabel>
                    <Input
                      id="ai-facebook"
                      spellCheck={false}
                      placeholder="Página o URL"
                      value={facebookUrl}
                      onChange={(e) => setFacebookUrl(e.target.value)}
                    />
                  </Field>
                </div>
              </FieldSet>
            </FieldGroup>
          </CardContent>

          <CardFooter className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-5">
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={onBackToManual}>
                <ArrowLeft data-icon="inline-start" aria-hidden="true" />
                Formulario manual
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void runResearch({ demo: true })}
              >
                Probar ejemplo
              </Button>
            </div>

            <Button type="submit">
              <Search data-icon="inline-start" aria-hidden="true" />
              Investigar mi negocio
            </Button>
          </CardFooter>
        </form>
      </Card>
    );
  }

  // --- STATE 2: STREAMING PROGRESS ---
  if (phase === "researching") {
    return (
      <Card className="gap-6">
        <CardHeader className="border-b border-border pb-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2.5 text-xl">
              <Spinner className="text-primary" aria-hidden="true" />
              <span>Investigando tu negocio…</span>
            </CardTitle>
            <Badge variant="accent">MiniMax M4</Badge>
          </div>
          <CardDescription>
            Consultamos solo fuentes públicas respetando robots.txt. Ningún dato se guarda hasta que lo revises.
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-5">
          <div role="status" aria-live="polite" className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="font-medium text-foreground">
                {progress?.label ?? "Analizando información…"}
              </span>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {Math.round(progress?.progress ?? 10)}%
              </span>
            </div>
            <Progress
              value={progress?.progress ?? 10}
              aria-label={`Progreso de investigación: ${Math.round(progress?.progress ?? 10)}%`}
            />
            {progress?.detail ? (
              <p className="text-xs text-muted-foreground">{progress.detail}</p>
            ) : null}
          </div>

          {liveSources.length > 0 ? (
            <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3.5">
              <p className="text-xs font-medium text-foreground">Fuentes consultadas</p>
              <ul className="flex flex-col gap-1.5 text-xs">
                {liveSources.map((src, idx) => (
                  <li key={`${src.url}-${idx}`} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-muted-foreground">
                      {src.title || src.url}
                    </span>
                    <Badge
                      variant={
                        src.status === "ok"
                          ? "success"
                          : src.status === "blocked_robots"
                            ? "warning"
                            : "neutral"
                      }
                    >
                      {src.status === "ok"
                        ? `${src.extractedFields.length} campos`
                        : src.status === "blocked_robots"
                          ? "robots.txt"
                          : src.status === "timeout"
                            ? "Tiempo agotado"
                            : "No accesible"}
                    </Badge>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </CardContent>

        <CardFooter className="justify-between border-t border-border pt-5">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              abortRef.current?.abort();
              setPhase("intake");
            }}
          >
            Cancelar
          </Button>
          <span className="text-xs text-muted-foreground">
            Buscando datos verificables en fuentes públicas…
          </span>
        </CardFooter>
      </Card>
    );
  }

  // --- STATE 3: DISAMBIGUATION (HOMONYMS) ---
  if (phase === "disambiguation" && result) {
    const chosen = result.candidates.find((c) => c.id === selectedCandidateId) ?? result.candidates[0];

    return (
      <Card className="gap-6">
        <CardHeader className="border-b border-border pb-5">
          <CardTitle className="text-xl">Encontramos varios negocios parecidos</CardTitle>
          <CardDescription>
            Elige cuál es tu negocio para extraer sus datos exactos, o continúa usando solo tu descripción.
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-3">
            <legend className="sr-only">Selecciona tu negocio entre los candidatos encontrados</legend>
            {result.candidates.map((cand) => {
              const selected = cand.id === selectedCandidateId;
              return (
                <label
                  key={cand.id}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors",
                    selected
                      ? "border-primary bg-primary-soft/45"
                      : "border-border bg-card hover:border-border-strong hover:bg-muted/40",
                  )}
                >
                  <input
                    type="radio"
                    name="research-candidate"
                    value={cand.id}
                    checked={selected}
                    onChange={() => setSelectedCandidateId(cand.id)}
                    className="mt-1 size-4 accent-[var(--primary)]"
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground">{cand.name}</span>
                      {cand.sector ? <Badge variant="secondary">{cand.sector}</Badge> : null}
                      {cand.city ? <Badge variant="outline">{cand.city}</Badge> : null}
                    </div>
                    {cand.address ? (
                      <p className="text-xs text-muted-foreground">{cand.address}</p>
                    ) : null}
                    {cand.snippet ? (
                      <p className="text-xs leading-relaxed text-muted-foreground">{cand.snippet}</p>
                    ) : null}
                    {isSafeHttpUrl(cand.url) ? (
                      <a
                        href={cand.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex w-fit items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
                      >
                        <span className="truncate">{cand.url}</span>
                        <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                      </a>
                    ) : null}
                  </div>
                </label>
              );
            })}
          </fieldset>
        </CardContent>

        <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setPhase("intake")}>
              <ArrowLeft data-icon="inline-start" aria-hidden="true" />
              Cambiar búsqueda
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={handleSkipDisambiguation}>
              Ninguno es el mío
            </Button>
          </div>
          <Button
            type="button"
            disabled={!chosen}
            onClick={() => {
              if (chosen) handleSelectCandidate(chosen);
            }}
          >
            <Search data-icon="inline-start" aria-hidden="true" />
            Investigar este negocio
          </Button>
        </CardFooter>
      </Card>
    );
  }

  // --- STATE 4: VERIFICATION & CONFIRMATION ---
  if (!result || !draft) return null;

  const p: ResearchedProfile = result.profile;
  const filledCount = [
    draft.name,
    draft.sector,
    draft.description,
    draft.valueProposition,
    draft.audience,
    draft.address,
    draft.city,
    draft.phone,
    draft.email,
    draft.hours,
    draft.website,
    draft.googleBusiness,
    draft.instagram,
    draft.tiktok,
    draft.facebook,
    draft.brandTone,
  ].filter((v) => v.trim().length > 0).length
    + (draft.servicesOrProducts.length > 0 ? 1 : 0)
    + (draft.brandColors.length > 0 ? 1 : 0);

  const addService = () => {
    const trimmed = serviceInput.trim();
    if (!trimmed) return;
    if (!draft.servicesOrProducts.includes(trimmed)) {
      updateDraftField("servicesOrProducts", [...draft.servicesOrProducts, trimmed]);
    }
    setServiceInput("");
  };

  const addGoal = () => {
    const trimmed = goalInput.trim();
    if (!trimmed) return;
    if (!draft.suggestedGoals.includes(trimmed)) {
      updateDraftField("suggestedGoals", [...draft.suggestedGoals, trimmed]);
    }
    setGoalInput("");
  };

  const addColor = () => {
    const normalized = colorInput.trim().toUpperCase();
    if (!/^#[0-9A-F]{6}$/.test(normalized)) return;
    if (!draft.brandColors.includes(normalized)) {
      updateDraftField("brandColors", [...draft.brandColors, normalized]);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Mandatory AI accuracy warning banner */}
      <Alert variant="warning" role="alert">
        <AlertTriangle aria-hidden="true" />
        <AlertTitle>¿Esta información es correcta?</AlertTitle>
        <AlertDescription>
          La IA puede equivocarse. Revisa antes de guardar. Ningún dato se guarda hasta que pulses «Sí, es correcto — guardar».
        </AlertDescription>
      </Alert>

      {/* Clear fictional example banner when in demo mode */}
      {result.isExample ? (
        <Alert variant="accent" role="status">
          <Sparkles aria-hidden="true" />
          <AlertTitle>Ejemplo ficticio · La Fonda de Mario</AlertTitle>
          <AlertDescription>
            Estos datos son un ejemplo de demostración claramente marcado como ficticio y no corresponden a un negocio real.
          </AlertDescription>
        </Alert>
      ) : null}

      <Card className="gap-6">
        <CardHeader className="border-b border-border pb-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <CardTitle className="text-xl">
                {draft.name.trim() || "Revisa la ficha investigada"}
              </CardTitle>
              <CardDescription>{result.querySummary}</CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary">{SEARCH_METHOD_LABELS[result.searchMethod]}</Badge>
              <Badge variant="outline" className="font-mono tabular-nums">
                {filledCount} campos · {(result.elapsedMs / 1000).toFixed(1)} s
              </Badge>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-xs">
            <span className="text-muted-foreground">
              {editing
                ? "Modo edición activo: corrige cualquier campo directamente."
                : "Revisa cada dato y su fuente. Pulsa «Corregir» si quieres cambiar algo."}
            </span>
            <Button
              type="button"
              size="xs"
              variant={editing ? "secondary" : "outline"}
              onClick={() => setEditing((prev) => !prev)}
            >
              {editing ? (
                <>
                  <Check data-icon="inline-start" aria-hidden="true" />
                  Terminar edición
                </>
              ) : (
                <>
                  <Pencil data-icon="inline-start" aria-hidden="true" />
                  Corregir
                </>
              )}
            </Button>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-7">
          {localError || submitError ? (
            <Alert variant="destructive" role="alert" aria-live="assertive">
              <AlertCircle aria-hidden="true" />
              <AlertDescription>{localError || submitError}</AlertDescription>
            </Alert>
          ) : null}

          {result.warnings.length > 0 ? (
            <div className="rounded-lg border border-border bg-muted/35 p-3.5 text-xs text-muted-foreground">
              <p className="mb-1 font-medium text-foreground">Notas de la investigación</p>
              <ul className="list-disc space-y-1 pl-4">
                {result.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* SECTION 1: Identity & Offering */}
          <FieldSet className="gap-4">
            <FieldLegend variant="label" className="text-sm font-semibold text-foreground">
              1. Identidad, propuesta y servicios
            </FieldLegend>
            <div className="grid gap-4 sm:grid-cols-2">
              <ReviewStringField
                id="ver-name"
                label="Nombre del negocio"
                required
                value={draft.name}
                suggestion={p.name}
                edited={editedFields.has("name")}
                editing={editing}
                placeholder="Ej. La Fonda de Mario"
                onChange={(val) => updateDraftField("name", val)}
              />
              <ReviewStringField
                id="ver-sector"
                label="Sector"
                value={draft.sector}
                suggestion={p.sector}
                edited={editedFields.has("sector")}
                editing={editing}
                placeholder="Ej. Restaurante de cocina tradicional"
                onChange={(val) => updateDraftField("sector", val)}
              />
            </div>

            <ReviewStringField
              id="ver-description"
              label="Descripción"
              multiline
              value={draft.description}
              suggestion={p.description}
              edited={editedFields.has("description")}
              editing={editing}
              placeholder="Qué hace especial a tu negocio…"
              onChange={(val) => updateDraftField("description", val)}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <ReviewStringField
                id="ver-value-prop"
                label="Propuesta de valor"
                multiline
                value={draft.valueProposition}
                suggestion={p.valueProposition}
                edited={editedFields.has("valueProposition")}
                editing={editing}
                placeholder="Por qué te eligen tus clientes…"
                onChange={(val) => updateDraftField("valueProposition", val)}
              />
              <ReviewStringField
                id="ver-audience"
                label="Público objetivo"
                multiline
                value={draft.audience}
                suggestion={p.audience}
                edited={editedFields.has("audience")}
                editing={editing}
                placeholder="Ej. Vecinos del barrio, familias, turistas…"
                onChange={(val) => updateDraftField("audience", val)}
              />
            </div>

            {/* Services / products / menu */}
            <Field>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <FieldLabel htmlFor="ver-services-input">Servicios, productos o carta</FieldLabel>
                <ProvenanceTag
                  suggestion={p.servicesOrProducts}
                  edited={editedFields.has("servicesOrProducts")}
                  hasValue={draft.servicesOrProducts.length > 0}
                />
              </div>
              {editing ? (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <Input
                      id="ver-services-input"
                      placeholder="Añadir plato, servicio o producto…"
                      value={serviceInput}
                      onChange={(e) => setServiceInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addService();
                        }
                      }}
                    />
                    <Button type="button" variant="secondary" size="sm" onClick={addService}>
                      <Plus data-icon="inline-start" aria-hidden="true" />
                      Añadir
                    </Button>
                  </div>
                  {draft.servicesOrProducts.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {draft.servicesOrProducts.map((item) => (
                        <Badge key={item} variant="secondary" className="gap-1.5 py-1 pl-2.5 pr-1.5">
                          <span>{item}</span>
                          <button
                            type="button"
                            aria-label={`Quitar ${item}`}
                            onClick={() =>
                              updateDraftField(
                                "servicesOrProducts",
                                draft.servicesOrProducts.filter((s) => s !== item),
                              )
                            }
                            className="inline-flex size-4 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground"
                          >
                            <X className="size-3" aria-hidden="true" />
                          </button>
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : draft.servicesOrProducts.length > 0 ? (
                <div className="flex flex-wrap gap-2 rounded-md border border-border bg-background p-3">
                  {draft.servicesOrProducts.map((item) => (
                    <Badge key={item} variant="secondary">
                      {item}
                    </Badge>
                  ))}
                </div>
              ) : (
                <div className="rounded-md border border-dashed border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground italic">
                  Vacío — no encontrado automáticamente
                </div>
              )}
            </Field>
          </FieldSet>

          <Separator />

          {/* SECTION 2: Location & Contact */}
          <FieldSet className="gap-4">
            <FieldLegend variant="label" className="text-sm font-semibold text-foreground">
              2. Ubicación, contacto y horarios
            </FieldLegend>
            <ReviewStringField
              id="ver-address"
              label="Dirección"
              value={draft.address}
              suggestion={p.address}
              edited={editedFields.has("address")}
              editing={editing}
              placeholder="Calle, número y código postal"
              onChange={(val) => updateDraftField("address", val)}
            />
            <div className="grid gap-4 sm:grid-cols-3">
              <ReviewStringField
                id="ver-city"
                label="Ciudad"
                value={draft.city}
                suggestion={p.city}
                edited={editedFields.has("city")}
                editing={editing}
                onChange={(val) => updateDraftField("city", val)}
              />
              <ReviewStringField
                id="ver-region"
                label="Región / Provincia"
                value={draft.region}
                suggestion={p.region}
                edited={editedFields.has("region")}
                editing={editing}
                onChange={(val) => updateDraftField("region", val)}
              />
              <ReviewStringField
                id="ver-country"
                label="País"
                value={draft.country}
                suggestion={p.country}
                edited={editedFields.has("country")}
                editing={editing}
                onChange={(val) => updateDraftField("country", val)}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <ReviewStringField
                id="ver-phone"
                label="Teléfono"
                type="tel"
                value={draft.phone}
                suggestion={p.phone}
                edited={editedFields.has("phone")}
                editing={editing}
                placeholder="+34 910 000 000"
                onChange={(val) => updateDraftField("phone", val)}
              />
              <ReviewStringField
                id="ver-email"
                label="Correo de contacto"
                type="email"
                value={draft.email}
                suggestion={p.email}
                edited={editedFields.has("email")}
                editing={editing}
                placeholder="hola@tunegocio.com"
                onChange={(val) => updateDraftField("email", val)}
              />
            </div>

            <ReviewStringField
              id="ver-hours"
              label="Horarios"
              multiline
              value={draft.hours}
              suggestion={p.hours}
              edited={editedFields.has("hours")}
              editing={editing}
              placeholder="Ej. Lun–Dom 13:00–23:30"
              onChange={(val) => updateDraftField("hours", val)}
            />
          </FieldSet>

          <Separator />

          {/* SECTION 3: Web & Social Links */}
          <FieldSet className="gap-4">
            <FieldLegend variant="label" className="text-sm font-semibold text-foreground">
              3. Web y redes sociales
            </FieldLegend>
            <div className="grid gap-4 sm:grid-cols-2">
              <ReviewStringField
                id="ver-website"
                label="Sitio web"
                type="url"
                value={draft.website}
                suggestion={p.website}
                edited={editedFields.has("website")}
                editing={editing}
                placeholder="https://tunegocio.com"
                onChange={(val) => updateDraftField("website", val)}
              />
              <ReviewStringField
                id="ver-gbp"
                label="Perfil de Google Business"
                type="url"
                value={draft.googleBusiness}
                suggestion={p.googleBusiness}
                edited={editedFields.has("googleBusiness")}
                editing={editing}
                placeholder="https://maps.google.com/…"
                onChange={(val) => updateDraftField("googleBusiness", val)}
              />
              <ReviewStringField
                id="ver-instagram"
                label="Instagram"
                value={draft.instagram}
                suggestion={p.instagram}
                edited={editedFields.has("instagram")}
                editing={editing}
                placeholder="@tunegocio o https://instagram.com/…"
                onChange={(val) => updateDraftField("instagram", val)}
              />
              <ReviewStringField
                id="ver-tiktok"
                label="TikTok"
                value={draft.tiktok}
                suggestion={p.tiktok}
                edited={editedFields.has("tiktok")}
                editing={editing}
                placeholder="@tunegocio o https://tiktok.com/@…"
                onChange={(val) => updateDraftField("tiktok", val)}
              />
              <ReviewStringField
                id="ver-facebook"
                label="Facebook"
                value={draft.facebook}
                suggestion={p.facebook}
                edited={editedFields.has("facebook")}
                editing={editing}
                placeholder="https://facebook.com/…"
                onChange={(val) => updateDraftField("facebook", val)}
              />
              <ReviewStringField
                id="ver-youtube"
                label="YouTube"
                value={draft.youtube}
                suggestion={p.youtube}
                edited={editedFields.has("youtube")}
                editing={editing}
                placeholder="https://youtube.com/@…"
                onChange={(val) => updateDraftField("youtube", val)}
              />
            </div>
          </FieldSet>

          <Separator />

          {/* SECTION 4: Brand Tone, Colors & Goals */}
          <FieldSet className="gap-4">
            <FieldLegend variant="label" className="text-sm font-semibold text-foreground">
              4. Marca sugerida y objetivos
            </FieldLegend>
            <ReviewStringField
              id="ver-tone"
              label="Tono de marca sugerido"
              multiline
              value={draft.brandTone}
              suggestion={p.brandTone}
              edited={editedFields.has("brandTone")}
              editing={editing}
              placeholder="Ej. Cercano, cálido y honesto…"
              onChange={(val) => updateDraftField("brandTone", val)}
            />

            {/* Brand Colors */}
            <Field>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <FieldLabel htmlFor="ver-color-input">Colores detectados</FieldLabel>
                <ProvenanceTag
                  suggestion={p.brandColors}
                  edited={editedFields.has("brandColors")}
                  hasValue={draft.brandColors.length > 0}
                />
              </div>
              {editing ? (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <input
                      aria-label="Selector de color de marca"
                      type="color"
                      value={/^#[0-9a-fA-F]{6}$/.test(colorInput) ? colorInput : "#B83823"}
                      onChange={(e) => setColorInput(e.target.value.toUpperCase())}
                      className="h-9 w-11 cursor-pointer rounded-md border border-input bg-card p-1"
                    />
                    <Input
                      id="ver-color-input"
                      value={colorInput}
                      onChange={(e) => setColorInput(e.target.value.toUpperCase())}
                      placeholder="#B83823"
                      className="max-w-36 font-mono"
                    />
                    <Button type="button" variant="secondary" size="sm" onClick={addColor}>
                      <Plus data-icon="inline-start" aria-hidden="true" />
                      Añadir color
                    </Button>
                  </div>
                  {draft.brandColors.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {draft.brandColors.map((hex) => (
                        <Badge key={hex} variant="outline" className="gap-1.5 py-1 pl-2 pr-1.5 font-mono">
                          <span
                            className="size-3.5 rounded-full border border-border"
                            style={{ backgroundColor: hex }}
                            aria-hidden="true"
                          />
                          <span>{hex}</span>
                          <button
                            type="button"
                            aria-label={`Quitar color ${hex}`}
                            onClick={() =>
                              updateDraftField(
                                "brandColors",
                                draft.brandColors.filter((c) => c !== hex),
                              )
                            }
                            className="inline-flex size-4 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <X className="size-3" aria-hidden="true" />
                          </button>
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : draft.brandColors.length > 0 ? (
                <div className="flex flex-wrap gap-2 rounded-md border border-border bg-background p-3">
                  {draft.brandColors.map((hex) => (
                    <span
                      key={hex}
                      className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-2.5 py-1 font-mono text-xs text-foreground"
                    >
                      <span
                        className="size-3.5 rounded-full border border-border"
                        style={{ backgroundColor: hex }}
                        aria-hidden="true"
                      />
                      <span>{hex}</span>
                    </span>
                  ))}
                </div>
              ) : (
                <div className="rounded-md border border-dashed border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground italic">
                  Vacío — no se detectaron colores de marca
                </div>
              )}
            </Field>

            {/* Suggested Goals */}
            <Field>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <FieldLabel htmlFor="ver-goal-input">Objetivos sugeridos</FieldLabel>
                <ProvenanceTag
                  suggestion={p.suggestedGoals}
                  edited={editedFields.has("suggestedGoals")}
                  hasValue={draft.suggestedGoals.length > 0}
                />
              </div>
              {editing ? (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <Input
                      id="ver-goal-input"
                      placeholder="Añadir objetivo de marketing…"
                      value={goalInput}
                      onChange={(e) => setGoalInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addGoal();
                        }
                      }}
                    />
                    <Button type="button" variant="secondary" size="sm" onClick={addGoal}>
                      <Plus data-icon="inline-start" aria-hidden="true" />
                      Añadir
                    </Button>
                  </div>
                  {draft.suggestedGoals.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {draft.suggestedGoals.map((g) => (
                        <Badge key={g} variant="secondary" className="gap-1.5 py-1 pl-2.5 pr-1.5">
                          <span>{g}</span>
                          <button
                            type="button"
                            aria-label={`Quitar objetivo ${g}`}
                            onClick={() =>
                              updateDraftField(
                                "suggestedGoals",
                                draft.suggestedGoals.filter((item) => item !== g),
                              )
                            }
                            className="inline-flex size-4 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground"
                          >
                            <X className="size-3" aria-hidden="true" />
                          </button>
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : draft.suggestedGoals.length > 0 ? (
                <div className="flex flex-wrap gap-2 rounded-md border border-border bg-background p-3">
                  {draft.suggestedGoals.map((g) => (
                    <Badge key={g} variant="secondary">
                      {g}
                    </Badge>
                  ))}
                </div>
              ) : (
                <div className="rounded-md border border-dashed border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground italic">
                  Vacío — podrás añadir objetivos cuando quieras
                </div>
              )}
              <FieldDescription className="text-xs">
                Los campos vacíos se guardarán como «pendientes» para que los completes luego en Configuración.
              </FieldDescription>
            </Field>
          </FieldSet>

          {/* Consulted sources footer list */}
          {result.sources.length > 0 ? (
            <>
              <Separator />
              <div className="flex flex-col gap-2">
                <p className="text-xs font-medium text-foreground">
                  Fuentes consultadas ({result.sources.length})
                </p>
                <ul className="flex flex-col gap-1.5 text-xs">
                  {result.sources.map((src, idx) => (
                    <li
                      key={`${src.url}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/70 bg-muted/30 px-3 py-1.5"
                    >
                      {isSafeHttpUrl(src.url) ? (
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-w-0 items-center gap-1.5 font-medium text-foreground underline-offset-4 hover:text-primary hover:underline"
                        >
                          <span className="truncate">{src.title || src.url}</span>
                          <ExternalLink className="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                        </a>
                      ) : (
                        <span className="truncate text-muted-foreground">{src.title || src.url}</span>
                      )}
                      <Badge variant={src.status === "ok" ? "success" : "neutral"}>
                        {src.status === "ok"
                          ? "Verificada"
                          : src.status === "blocked_robots"
                            ? "Bloqueada por robots.txt"
                            : src.status === "timeout"
                              ? "Tiempo agotado"
                              : "No accesible"}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          ) : null}
        </CardContent>

        <CardFooter className="flex flex-col gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={submitting}
              onClick={() => {
                setPhase("intake");
                setLocalError(null);
              }}
            >
              <ArrowLeft data-icon="inline-start" aria-hidden="true" />
              Nueva búsqueda
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submitting}
              onClick={() => onTransferToWizard(draft)}
            >
              Ajustar vídeo en el asistente completo
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => setEditing((prev) => !prev)}
            >
              <Pencil data-icon="inline-start" aria-hidden="true" />
              {editing ? "Revisar cambios" : "Corregir"}
            </Button>
            <Button
              type="button"
              disabled={submitting}
              onClick={() => void handleConfirm()}
            >
              {submitting ? (
                <>
                  <Spinner data-icon="inline-start" aria-hidden="true" />
                  <span>Guardando…</span>
                </>
              ) : (
                <>
                  <CheckCircle2 data-icon="inline-start" aria-hidden="true" />
                  <span>Sí, es correcto — guardar</span>
                </>
              )}
            </Button>
          </div>
        </CardFooter>
      </Card>
    </div>
  );
}
