import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { ContentStatus, JobStatus, JobType } from "@mos/schemas";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function slugify(input: string): string {
  const normalized = input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  if (normalized.length >= 2) return normalized;
  return `negocio-${Math.random().toString(36).slice(2, 6)}`;
}

export function formatDuration(seconds?: number): string {
  if (seconds === undefined || Number.isNaN(seconds)) return "—";
  const total = Math.max(0, Math.round(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

const DATE_SHORT_FORMATTER = new Intl.DateTimeFormat("es-ES", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

const DAY_MONTH_FORMATTER = new Intl.DateTimeFormat("es-ES", {
  weekday: "short",
  day: "numeric",
  month: "long",
});

export function formatDateShort(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return DATE_SHORT_FORMATTER.format(date);
}

export function formatDayMonth(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return DAY_MONTH_FORMATTER.format(date);
}

export const CONTENT_STATUS_LABELS: Record<ContentStatus, string> = {
  draft: "Borrador",
  rendering: "Renderizando",
  in_review: "En revisión",
  changes_requested: "Cambios pedidos",
  approved: "Aprobado",
  final_ready: "Final listo",
  scheduled: "Programado",
  published: "Publicado",
  rejected: "Descartado",
};

export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  queued: "En cola",
  analyzing: "Analizando",
  processing: "Procesando",
  review: "Listo para revisar",
  approved: "Aprobado",
  completed: "Completado",
  failed: "Con error",
  cancelled: "Cancelado",
};

export const JOB_TYPE_LABELS: Record<JobType, string> = {
  import_path: "Importación desde equipo",
  intake_batch: "Subida desde navegador",
  analyze_reference: "Analizar referencia de estilo",
  delete_reference: "Eliminar referencia de estilo",
  import: "Importar material",
  proxy: "Generar copias ligeras",
  contact_sheet: "Hojas de contacto",
  transcribe: "Transcripción",
  render_preview: "Generar vista previa 720p",
  render_final: "Generar máster final",
  photo_enhance: "Ajuste de foto",
  qa: "Control de calidad",
  analytics_public_sync: "Actualizar estadísticas públicas",
  build_website: "Generar web Astro",
  report: "Informe de resultados",
};

export const STYLE_REFERENCE_STATUS_LABELS: Record<string, string> = {
  pending: "En cola",
  downloading: "Descargando",
  analysing: "Analizando",
  awaiting_visual: "Esperando análisis visual",
  ready: "Listo",
  failed: "Error",
};

export const STYLE_PLATFORM_LABELS: Record<string, string> = {
  youtube: "YouTube",
  instagram: "Instagram",
  tiktok: "TikTok",
  vimeo: "Vimeo",
  facebook: "Facebook",
};

export const CAMPAIGN_STATUS_LABELS: Record<string, string> = {
  planning: "Planificando",
  producing: "Produciendo",
  in_review: "En revisión",
  approved: "Aprobada",
  scheduled: "Programada",
  done: "Completada",
  archived: "Archivada",
};

export const PLATFORM_LABELS: Record<string, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  tiktok: "TikTok",
  youtube: "YouTube",
  website: "Web",
  google_business: "Google Business",
  other: "Otro",
};

export const RULE_SCOPE_LABELS: Record<string, string> = {
  all: "Todo el contenido",
  video: "Vídeo y reels",
  photo: "Fotografía",
  copy: "Textos y subtítulos",
  web: "Sitio web",
};

export const CALENDAR_STATUS_LABELS: Record<string, string> = {
  proposed: "Propuesto",
  confirmed: "Confirmado",
  published: "Publicado",
};

export const PENDING_FIELD_LABELS: Record<string, string> = {
  sector: "Sector del negocio",
  offering: "Qué vendes y productos estrella",
  audience: "Público objetivo",
  "location.address": "Dirección del local",
  "brand.tone": "Tono de marca",
  "brand.colors": "Paleta de colores",
  "brand.logoPath": "Logotipo de marca",
  "brand.protagonists": "Protagonistas en cámara",
  "preferences.music": "Música de fondo",
  "preferences.closingCard": "Cierre de marca",
  "contact.phone": "Teléfono de contacto",
  "contact.email": "Correo de contacto",
  "contact.website": "Sitio web actual",
  "contact.hours": "Horarios de apertura",
};
