"use client";

import * as React from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  Copy,
  RefreshCw,
} from "lucide-react";
import type { ContentItem, ContentStatus, JobStatus } from "@mos/schemas";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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

/** Unified, consistent Spanish badge for content format (Reel, Foto, Carrusel...). */
export function ContentKindBadge({
  kind,
  className,
}: {
  kind: ContentItem["kind"];
  className?: string;
}) {
  return (
    <Badge
      variant="neutral"
      className={cn("font-sans font-medium normal-case tracking-normal", className)}
    >
      {CONTENT_KIND_LABELS[kind] ?? kind}
    </Badge>
  );
}

type UnifiedStatusKind =
  | { domain: "content"; status: ContentStatus }
  | { domain: "job"; status: JobStatus }
  | { domain: "campaign"; status: string }
  | { domain: "calendar"; status: string };

const DOT_TONES: Record<NonNullable<BadgeProps["variant"]>, string> = {
  ok: "bg-ok",
  warn: "bg-warn",
  error: "bg-error",
  accent: "bg-accent",
  neutral: "bg-ink-subtle",
  ink: "bg-canvas",
};

/**
 * Single coherent status badge across all internal views (content, job, campaign, calendar).
 * Renders a crisp dot indicator + consistent Spanish label.
 */
export function EntityStatusBadge({
  domain,
  status,
  className,
}: UnifiedStatusKind & { className?: string }) {
  let variant: NonNullable<BadgeProps["variant"]> = "neutral";
  let label: string = status;

  if (domain === "content") {
    label = CONTENT_STATUS_LABELS[status] ?? status;
    variant =
      status === "approved" || status === "final_ready" || status === "published"
        ? "ok"
        : status === "in_review" || status === "changes_requested" || status === "rendering"
          ? "warn"
          : status === "rejected"
            ? "error"
            : "neutral";
  } else if (domain === "job") {
    label = JOB_STATUS_LABELS[status] ?? status;
    variant =
      status === "completed" || status === "approved"
        ? "ok"
        : status === "review" || status === "processing" || status === "analyzing"
          ? "warn"
          : status === "failed"
            ? "error"
            : "neutral";
  } else if (domain === "campaign") {
    label = CAMPAIGN_STATUS_LABELS[status] ?? status;
    variant =
      status === "approved" || status === "done" || status === "scheduled"
        ? "ok"
        : status === "in_review" || status === "producing"
          ? "warn"
          : "neutral";
  } else {
    label = CALENDAR_STATUS_LABELS[status] ?? status;
    variant =
      status === "published"
        ? "ok"
        : status === "confirmed"
          ? "accent"
          : "warn";
  }

  return (
    <Badge variant={variant} className={cn("font-sans shrink-0 whitespace-nowrap", className)}>
      <span
        aria-hidden="true"
        className={cn("h-1.5 w-1.5 rounded-full shrink-0", DOT_TONES[variant])}
      />
      <span>{label}</span>
    </Badge>
  );
}

/**
 * Uniform page header for every internal /app/** view.
 * Serif (Fraunces) is applied ONLY here on the main page title (h1).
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
    <header
      className={cn(
        "flex flex-col gap-4 border-b border-border pb-5 md:flex-row md:items-end md:justify-between",
        className
      )}
    >
      <div className="space-y-1.5 min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="font-display text-2xl sm:text-[1.75rem] font-semibold tracking-[-0.02em] text-ink leading-tight">
            {title}
          </h1>
          {badge}
        </div>
        {description ? (
          <p className="text-sm text-ink-muted max-w-2xl leading-relaxed">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
      ) : null}
    </header>
  );
}

/**
 * Clean sans-serif section heading (explicitly overrides global h2/h3 serif rule
 * so serif stays strictly reserved for page titles).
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
      <h2 className="font-sans text-sm font-semibold tracking-[-0.01em] text-ink flex items-center gap-2">
        <span>{title}</span>
        {count !== undefined ? (
          <span className="font-mono text-xs font-normal text-ink-subtle tabular-nums">
            {count}
          </span>
        ) : null}
      </h2>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

/** Copy-to-clipboard button for technical identifiers inside collapsible details. */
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
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  if (compact) {
    return (
      <button
        type="button"
        onClick={() => void handleCopy()}
        title={`${label ? `${label}: ` : ""}${value} (clic para copiar)`}
        aria-label={`Copiar identificador ${label ?? value}`}
        className="inline-flex items-center gap-1 rounded-md border border-border bg-canvas px-1.5 py-0.5 font-mono text-[11px] text-ink-subtle hover:border-ink-subtle hover:text-ink transition-colors cursor-pointer"
      >
        <span>{value.slice(0, 10)}…</span>
        {copied ? (
          <Check className="h-3 w-3 text-ok" />
        ) : (
          <Copy className="h-3 w-3" />
        )}
      </button>
    );
  }

  return (
    <div className="flex items-center justify-between gap-3 py-1.5 text-xs">
      {label ? <span className="text-ink-muted shrink-0">{label}</span> : null}
      <div className="flex items-center gap-1.5 min-w-0">
        <code className="font-mono text-[11px] text-ink truncate" title={value}>
          {value}
        </code>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label={`Copiar ${label ?? "identificador"}`}
          title={copied ? "Copiado" : "Copiar al portapapeles"}
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-border bg-panel text-ink-muted hover:text-ink hover:bg-muted transition-colors cursor-pointer"
        >
          {copied ? (
            <Check className="h-3 w-3 text-ok" />
          ) : (
            <Copy className="h-3 w-3" />
          )}
        </button>
      </div>
    </div>
  );
}

/**
 * Collapsible technical metadata disclosure. Keeps Crockford IDs, hashes, and
 * technical traces accessible for engineers/audit without cluttering the UI.
 */
export function TechnicalDetailDisclosure({
  summary = "Detalle técnico",
  entries,
  className,
}: {
  summary?: string;
  entries: Array<{ label: string; value?: string | null; copyable?: boolean }>;
  className?: string;
}) {
  const validEntries = entries.filter((e) => e.value);
  if (validEntries.length === 0) return null;

  return (
    <details
      className={cn(
        "group rounded-lg border border-border bg-canvas/80 text-xs",
        className
      )}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 font-medium text-ink-muted hover:text-ink select-none">
        <span>{summary}</span>
        <ChevronDown className="h-3.5 w-3.5 text-ink-subtle transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-border px-3 py-2 divide-y divide-border/70">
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
              className="flex items-center justify-between gap-3 py-1.5"
            >
              <span className="text-ink-muted shrink-0">{entry.label}</span>
              <span className="font-mono text-[11px] text-ink truncate">
                {entry.value}
              </span>
            </div>
          )
        )}
      </div>
    </details>
  );
}

/** Honest, restrained error banner with optional retry button. */
export function ErrorBanner({
  message,
  onRetry,
  retryLabel = "Reintentar",
  className,
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#ecc0c0] bg-error-soft px-4 py-3 text-sm text-error",
        className
      )}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
        <span className="leading-relaxed">{message}</span>
      </div>
      {onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry} className="bg-panel shrink-0">
          <RefreshCw className="h-3.5 w-3.5" />
          {retryLabel}
        </Button>
      ) : null}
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
      <CardContent className="py-10 px-6 flex flex-col items-center justify-center text-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-canvas text-ink-subtle">
          <Icon className="h-5 w-5" />
        </div>
        <div className="space-y-1 max-w-md">
          <p className="font-sans text-sm font-semibold text-ink">{title}</p>
          <p className="text-xs text-ink-muted leading-relaxed">{description}</p>
        </div>
        {action ? <div className="pt-1">{action}</div> : null}
      </CardContent>
    </Card>
  );
}

/** Subtle loading skeleton block (no loud animations). */
export function LoadingSkeleton({
  rows = 3,
  className,
}: {
  rows?: number;
  className?: string;
}) {
  return (
    <div role="status" aria-label="Cargando" className={cn("space-y-3", className)}>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-16 rounded-xl border border-border bg-muted/60 animate-pulse"
        />
      ))}
    </div>
  );
}
