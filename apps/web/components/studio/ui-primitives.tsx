"use client";

import * as React from "react";
import {
  AlertCircle,
  Check,
  Copy,
  Info,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import { toast } from "sonner";
import type { ContentItem, ContentStatus, JobStatus } from "@mos/schemas";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  CALENDAR_STATUS_LABELS,
  CAMPAIGN_STATUS_LABELS,
  cn,
  CONTENT_STATUS_LABELS,
  JOB_STATUS_LABELS,
} from "@/lib/utils";

/** Consistent Spanish labels for every ContentItem["kind"] */
export const CONTENT_KIND_LABELS: Record<ContentItem["kind"], string> = {
  reel: "Reel",
  photo: "Foto",
  carousel: "Carrusel",
  story: "Historia",
  post: "Publicación",
};

/** Clean Spanish labels for technical MediaEngine QA checks */
export const QA_CHECK_LABELS: Record<string, string> = {
  duration: "Duración del archivo",
  resolution: "Resolución de salida",
  fps: "Cadencia de fotogramas",
  video_codec: "Códec de vídeo",
  audio_stream: "Pista de audio",
  audio_duration: "Duración de audio",
  sdr_bt709: "Color SDR BT.709",
  full_decode: "Decodificación íntegra",
  narration_source_cuts: "Cortes sin truncar palabras",
  narration_words: "Palabras conservadas en narración",
  narration_pauses: "Pausas entre palabras",
  audio_decoded_duration: "Duración de audio decodificado",
  audio_finite_samples: "Muestras de audio válidas",
  audio_packet_continuity: "Continuidad de paquetes de audio",
  audio_encoded_words: "Verificación de palabras codificadas",
  audio_loudness: "Sonoridad integrada (LUFS)",
  audio_true_peak: "Pico real de audio (dBTP)",
  subtitle_timeline: "Sincronía de subtítulos",
};

export function formatQaCheckName(name: string): string {
  return QA_CHECK_LABELS[name] ?? name;
}

/**
 * Formats seconds with Spanish decimal comma for short durations (e.g. "34,1 s")
 * or minutes + seconds for longer totals (e.g. "6 min 41 s").
 */
export function formatDurationPrecise(seconds?: number): string {
  if (seconds === undefined || Number.isNaN(seconds)) return "—";
  if (seconds < 60) {
    return `${seconds.toFixed(1).replace(".", ",")} s`;
  }
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins} min ${secs.toString().padStart(2, "0")} s`;
}

/** Accepts local demo WebP/JPG assets under /demo/studio/ or /demo/ in mock mode. */
export function studioDemoImagePath(path?: string): string | undefined {
  return path && /^\/demo\/(?:studio\/)?[a-z0-9-]+\.(?:webp|jpg|png)$/.test(path)
    ? path
    : undefined;
}

/**
 * Single semantic badge tone map shared across all internal views.
 * Uses shadcn Badge with WCAG AA+ warm editorial tones aligned with the product theme
 * (success #5A6B3A, warning #B7791F with AA text contrast, primary #B83823, destructive #B42318).
 */
export type SemanticTone =
  | "neutral"
  | "primary"
  | "success"
  | "warning"
  | "destructive"
  | "solid";

const TONE_CLASSES: Record<SemanticTone, string> = {
  neutral:
    "border-border bg-secondary/75 text-muted-foreground",
  primary:
    "border-primary/25 bg-primary/10 text-primary",
  success:
    "border-[#5A6B3A]/25 bg-[#5A6B3A]/10 text-[#3F4E26]",
  warning:
    "border-[#B7791F]/30 bg-[#B7791F]/12 text-[#7C4E0E]",
  destructive:
    "border-destructive/25 bg-destructive/10 text-destructive",
  solid:
    "border-foreground/85 bg-foreground/90 text-background",
};

const TONE_DOT_CLASSES: Record<SemanticTone, string> = {
  neutral: "bg-muted-foreground/70",
  primary: "bg-primary",
  success: "bg-[#5A6B3A]",
  warning: "bg-[#B7791F]",
  destructive: "bg-destructive",
  solid: "bg-background",
};

export function ToneBadge({
  tone = "neutral",
  dot = false,
  className,
  children,
}: {
  tone?: SemanticTone;
  dot?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Badge
      className={cn(
        "inline-flex items-center gap-1.5 font-sans font-medium whitespace-nowrap shrink-0",
        TONE_CLASSES[tone],
        className
      )}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className={cn("size-1.5 rounded-full shrink-0", TONE_DOT_CLASSES[tone])}
        />
      ) : null}
      {children}
    </Badge>
  );
}

/** Unified, consistent Spanish badge for content format (Reel, Foto, Carrusel…). */
export function ContentKindBadge({
  kind,
  className,
}: {
  kind: ContentItem["kind"];
  className?: string;
}) {
  return (
    <ToneBadge tone="neutral" className={className}>
      {CONTENT_KIND_LABELS[kind] ?? kind}
    </ToneBadge>
  );
}

type UnifiedStatusKind =
  | { domain: "content"; status: ContentStatus }
  | { domain: "job"; status: JobStatus }
  | { domain: "campaign"; status: string }
  | { domain: "calendar"; status: string };

const CONTENT_STATUS_TONES: Record<ContentStatus, SemanticTone> = {
  draft: "neutral",
  rendering: "warning",
  in_review: "warning",
  changes_requested: "warning",
  approved: "success",
  final_ready: "success",
  scheduled: "primary",
  published: "success",
  rejected: "destructive",
};

const JOB_STATUS_TONES: Record<JobStatus, SemanticTone> = {
  queued: "neutral",
  analyzing: "warning",
  processing: "warning",
  review: "warning",
  approved: "success",
  completed: "success",
  failed: "destructive",
  cancelled: "neutral",
};

const CAMPAIGN_STATUS_TONES: Record<string, SemanticTone> = {
  planning: "neutral",
  producing: "warning",
  in_review: "warning",
  approved: "success",
  scheduled: "primary",
  done: "success",
  archived: "neutral",
};

const CALENDAR_STATUS_TONES: Record<string, SemanticTone> = {
  proposed: "warning",
  confirmed: "primary",
  published: "success",
};

/**
 * Single coherent status badge across all internal views (content, job, campaign, calendar).
 */
export function EntityStatusBadge({
  domain,
  status,
  className,
}: UnifiedStatusKind & { className?: string }) {
  let tone: SemanticTone = "neutral";
  let label: string = status;

  if (domain === "content") {
    label = CONTENT_STATUS_LABELS[status] ?? status;
    tone = CONTENT_STATUS_TONES[status] ?? "neutral";
  } else if (domain === "job") {
    label = JOB_STATUS_LABELS[status] ?? status;
    tone = JOB_STATUS_TONES[status] ?? "neutral";
  } else if (domain === "campaign") {
    label = CAMPAIGN_STATUS_LABELS[status] ?? status;
    tone = CAMPAIGN_STATUS_TONES[status] ?? "neutral";
  } else {
    label = CALENDAR_STATUS_LABELS[status] ?? status;
    tone = CALENDAR_STATUS_TONES[status] ?? "warning";
  }

  return (
    <ToneBadge tone={tone} dot className={className}>
      <span>{label}</span>
    </ToneBadge>
  );
}

/**
 * Uniform page header for every internal /app/** view.
 * Brand serif (Fraunces) is applied ONLY here on the main page title (h1).
 */
export function PageHeader({
  title,
  description,
  badge,
  actions,
  className,
}: {
  title: string;
  description?: React.ReactNode;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("flex flex-col gap-4", className)}>
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl sm:text-[1.75rem] font-semibold tracking-[-0.02em] text-foreground leading-tight text-balance">
              {title}
            </h1>
            {badge}
          </div>
          {description ? (
            <p className="text-sm text-muted-foreground max-w-2xl leading-relaxed text-pretty">
              {description}
            </p>
          ) : null}
        </div>
        {actions ? (
          <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
        ) : null}
      </div>
      <Separator />
    </header>
  );
}

/**
 * Clean sans-serif section heading (strictly sans, never serif).
 */
export function SectionHeading({
  title,
  count,
  action,
  className,
}: {
  title: string;
  count?: number;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center justify-between gap-3", className)}>
      <h2 className="font-sans text-sm font-semibold tracking-[-0.01em] text-foreground flex items-center gap-2">
        <span>{title}</span>
        {count !== undefined ? (
          <span className="font-mono text-xs font-normal text-muted-foreground tabular-nums">
            {count}
          </span>
        ) : null}
      </h2>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

/**
 * Copy-to-clipboard technical identifier with shadcn Tooltip and Sonner confirmation.
 */
export function CopyableId({
  label,
  value,
  compact = false,
}: {
  label?: string;
  value: string;
  compact?: boolean;
}) {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(label ? `${label} copiado` : "Identificador copiado");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("No se pudo copiar al portapapeles.");
    }
  };

  if (compact) {
    return (
      <TooltipProvider delayDuration={150}>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => void handleCopy()}
              aria-label={`Copiar identificador ${label ?? value}`}
              className="inline-flex h-6 items-center gap-1 rounded-md border border-border bg-background px-1.5 font-mono text-[11px] text-muted-foreground transition-[color,border-color,transform] duration-150 ease-out hover:border-foreground/30 hover:text-foreground active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 cursor-pointer"
            >
              <span translate="no">{value.slice(0, 10)}…</span>
              {copied ? (
                <Check aria-hidden="true" className="size-3 text-[#5A6B3A]" />
              ) : (
                <Copy aria-hidden="true" className="size-3" />
              )}
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" className="font-mono text-[11px]">
            {copied ? "Copiado" : `${label ? `${label}: ` : ""}${value} · Clic para copiar`}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }

  return (
    <div className="flex items-center justify-between gap-3 py-2 text-xs">
      {label ? <span className="text-muted-foreground shrink-0">{label}</span> : null}
      <div className="flex items-center gap-1.5 min-w-0">
        <code
          translate="no"
          className="font-mono text-[11px] text-foreground truncate"
          title={value}
        >
          {value}
        </code>
        <TooltipProvider delayDuration={150}>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => void handleCopy()}
                aria-label={`Copiar ${label ?? "identificador"}`}
                className="size-7 shrink-0"
              >
                {copied ? (
                  <Check aria-hidden="true" className="size-3.5 text-[#5A6B3A]" />
                ) : (
                  <Copy aria-hidden="true" className="size-3.5" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">
              {copied ? "Copiado" : "Copiar al portapapeles"}
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>
    </div>
  );
}

/**
 * Technical metadata Sheet using shadcn Sheet + CopyableId.
 * Keeps Crockford IDs, hashes, and render traces accessible without cluttering the UI.
 */
export function TechnicalDetailDisclosure({
  summary = "Detalle técnico e identificadores",
  description = "Identificadores de trazabilidad, huella SHA-256 y metadatos de render.",
  entries,
  className,
}: {
  summary?: string;
  description?: string;
  entries: Array<{ label: string; value?: string | null; copyable?: boolean }>;
  className?: string;
}) {
  const validEntries = entries.filter((e) => e.value);
  if (validEntries.length === 0) return null;

  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn("w-full justify-between text-muted-foreground hover:text-foreground", className)}
        >
          <span className="inline-flex items-center gap-2">
            <SlidersHorizontal aria-hidden="true" className="size-3.5" />
            {summary}
          </span>
          <span className="font-mono text-[11px] tabular-nums">
            {validEntries.length} campos
          </span>
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="w-full sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="font-sans text-base">{summary}</SheetTitle>
          <SheetDescription>{description}</SheetDescription>
        </SheetHeader>
        <div className="px-4 flex flex-col divide-y divide-border">
          {validEntries.map((entry) =>
            entry.copyable !== false ? (
              <CopyableId
                key={`${entry.label}-${entry.value}`}
                label={entry.label}
                value={entry.value!}
              />
            ) : (
              <div
                key={`${entry.label}-${entry.value}`}
                className="flex items-center justify-between gap-3 py-2 text-xs"
              >
                <span className="text-muted-foreground shrink-0">{entry.label}</span>
                <span className="font-mono text-[11px] text-foreground truncate tabular-nums">
                  {entry.value}
                </span>
              </div>
            )
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** Honest, restrained error Alert with optional retry button. */
export function ErrorBanner({
  title = "No se pudo completar la operación",
  message,
  onRetry,
  retryLabel = "Reintentar",
  className,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}) {
  return (
    <Alert variant="destructive" className={cn("border-destructive/30 bg-destructive/5", className)}>
      <AlertCircle aria-hidden="true" />
      <div className="col-start-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-0.5 min-w-0">
          <AlertTitle className="font-sans text-sm font-medium">{title}</AlertTitle>
          <AlertDescription className="text-xs leading-relaxed text-destructive/90">
            {message}
          </AlertDescription>
        </div>
        {onRetry ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRetry}
            className="shrink-0 self-start sm:self-center"
          >
            <RefreshCw aria-hidden="true" data-icon="inline-start" />
            {retryLabel}
          </Button>
        ) : null}
      </div>
    </Alert>
  );
}

/** Subtle informational Alert (e.g. demo notes, pending onboarding fields). */
export function InfoBanner({
  title,
  description,
  tone = "neutral",
  action,
  role = "status",
  className,
}: {
  title?: string;
  description: React.ReactNode;
  tone?: "neutral" | "warning";
  action?: React.ReactNode;
  role?: "status" | "note";
  className?: string;
}) {
  return (
    <div
      role={role}
      className={cn(
        "flex flex-col gap-3 rounded-lg border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between",
        tone === "warning"
          ? "border-[#B7791F]/30 bg-[#B7791F]/8 text-foreground"
          : "border-border bg-card text-foreground",
        className
      )}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <Info
          aria-hidden="true"
          className={cn(
            "mt-0.5 size-4 shrink-0",
            tone === "warning" ? "text-[#8A5610]" : "text-muted-foreground"
          )}
        />
        <div className="flex flex-col gap-0.5 min-w-0 text-xs leading-relaxed">
          {title ? <p className="font-medium text-foreground">{title}</p> : null}
          <div className="text-muted-foreground">{description}</div>
        </div>
      </div>
      {action ? <div className="shrink-0 self-start sm:self-center">{action}</div> : null}
    </div>
  );
}

/** Consistent honest empty-state card. */
export function EmptyStateCard({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardContent className="py-12 px-6 flex flex-col items-center justify-center text-center gap-3">
        <div className="flex size-10 items-center justify-center rounded-lg border border-border bg-muted/60 text-muted-foreground">
          <Icon aria-hidden="true" className="size-5" />
        </div>
        <div className="flex flex-col gap-1 max-w-md">
          <p className="font-sans text-sm font-semibold text-foreground">{title}</p>
          <p className="text-xs text-muted-foreground leading-relaxed text-pretty">
            {description}
          </p>
        </div>
        {action ? <div className="pt-1">{action}</div> : null}
      </CardContent>
    </Card>
  );
}

/** Structured loading skeleton using shadcn Skeleton primitives. */
export function LoadingSkeleton({
  rows = 3,
  className,
}: {
  rows?: number;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-label="Cargando…"
      className={cn("flex flex-col gap-4", className)}
    >
      <div className="flex flex-col gap-2">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="flex flex-col gap-3">
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-16 w-full rounded-lg" />
        ))}
      </div>
    </div>
  );
}
