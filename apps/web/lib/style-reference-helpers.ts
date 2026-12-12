import {
  MAX_UPLOAD_BYTES,
  type ReferenceUploadMime,
  type StyleProfile,
  type StyleReference,
} from "@mos/schemas";
import { formatBytes } from "./utils.ts";

export const STYLE_VIDEO_ACCEPT =
  "video/mp4,video/quicktime,video/webm,video/x-m4v,.mp4,.mov,.webm,.m4v";

const VIDEO_EXT_TO_MIME: Record<string, ReferenceUploadMime> = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  m4v: "video/x-m4v",
};

export interface ValidatedStyleVideoFile {
  file: File;
  fileName: string;
  mime: ReferenceUploadMime;
  sizeBytes: number;
}

export function resolveStyleVideoMime(file: File): ReferenceUploadMime | null {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const extMime = VIDEO_EXT_TO_MIME[ext];
  if (extMime) return extMime;
  const rawType = file.type.toLowerCase();
  if (
    rawType === "video/mp4" ||
    rawType === "video/quicktime" ||
    rawType === "video/webm" ||
    rawType === "video/x-m4v"
  ) {
    return rawType;
  }
  return null;
}

export function validateStyleVideoFile(
  file: File
): { ok: true; value: ValidatedStyleVideoFile } | { ok: false; error: string; oversized?: boolean } {
  if (file.size <= 0) {
    return { ok: false, error: "El archivo seleccionado está vacío." };
  }
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const mime = VIDEO_EXT_TO_MIME[ext];
  if (!mime) {
    return {
      ok: false,
      error: `«${file.name}» no es un formato compatible. Usa vídeos MP4, MOV, WebM o M4V.`,
    };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      oversized: true,
      error: `«${file.name}» pesa ${formatBytes(file.size)} y supera el límite de 50\u00A0MB del almacenamiento web. Para archivos más grandes, analízalo desde tu equipo con el agente local usando add_style_reference.`,
    };
  }
  return {
    ok: true,
    value: {
      file,
      fileName: file.name.trim() || `referencia.${ext}`,
      mime,
      sizeBytes: file.size,
    },
  };
}

async function readFileBytes(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === "function") {
    return file.arrayBuffer();
  }
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error("No se pudo leer el archivo de vídeo."));
    reader.readAsArrayBuffer(file);
  });
}

export async function computeFileSha256(file: File): Promise<string> {
  const buffer = await readFileBytes(file);
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", buffer);
    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  }
  // Fallback for non-secure test contexts without SubtleCrypto.
  let hash = 2166136261;
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i]!;
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0").repeat(8);
}

export function formatDecimal(value?: number, maxDecimals = 1): string {
  if (value === undefined || Number.isNaN(value)) return "—";
  return value.toLocaleString("es-ES", {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
}

export function formatPercent(ratio?: number): string {
  if (ratio === undefined || Number.isNaN(ratio)) return "—";
  return `${Math.round(ratio * 100)}\u00A0%`;
}

export function formatTimecode(seconds?: number): string {
  if (seconds === undefined || Number.isNaN(seconds) || seconds < 0) return "00:00.0";
  const mins = Math.floor(seconds / 60);
  const rem = seconds - mins * 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${String(mins).padStart(2, "0")}:${String(whole).padStart(2, "0")}.${tenths}`;
}

export function referenceDisplayTitle(reference: StyleReference): string {
  if (reference.profile?.name) return reference.profile.name;
  if (reference.source.kind === "upload") return reference.source.fileName;
  try {
    const parsed = new URL(reference.source.url);
    const shortPath = parsed.pathname.replace(/\/$/, "");
    return `${STYLE_PLATFORM_NAMES[reference.source.platform] ?? reference.source.platform} · ${shortPath.slice(0, 36) || parsed.hostname}`;
  } catch {
    return reference.source.url.slice(0, 48);
  }
}

export function agentVisualInstruction(reference: Pick<StyleReference, "id" | "version">): string {
  return `Inspecciona visualmente la referencia ${reference.id} con get_style_reference (abre los fotogramas y la hoja de contacto) y registra el análisis con record_style_analysis usando expectedVersion ${reference.version}.`;
}

export function resolveKeyframeImageUrl(path?: string): string | null {
  if (!path) return null;
  if (path.startsWith("/demo/") || path.startsWith("https://") || path.startsWith("http://")) {
    return path;
  }
  return null;
}

export const STYLE_PLATFORM_NAMES: Record<string, string> = {
  youtube: "YouTube",
  instagram: "Instagram",
  tiktok: "TikTok",
  vimeo: "Vimeo",
  facebook: "Facebook",
};

export const TRANSITION_LABELS: Record<string, string> = {
  cut: "Corte seco",
  dissolve: "Disolvencia",
  fade: "Fundido",
  whip: "Barrido",
  unknown: "Sin clasificar",
};

export const MOTION_LABELS: Record<string, string> = {
  static: "Estático",
  handheld: "Cámara en mano",
  pan_tilt: "Paneo / inclinación",
  zoom_ish: "Acercamiento",
  fast_action: "Acción rápida",
};

export const POSITION_LABELS: Record<string, string> = {
  top: "Superior",
  middle: "Centro",
  bottom: "Inferior",
};

export const SUBTITLE_STYLE_LABELS: Record<StyleProfile["subtitles"]["style"], string> = {
  karaoke: "Karaoke",
  static: "Estáticos",
  none: "Sin subtítulos",
};

export const COLOR_PRESET_LABELS: Record<StyleProfile["color"]["preset"], string> = {
  natural: "Natural",
  "warm-natural": "Cálido natural",
  none: "Sin ajuste",
};

export const TEXT_ROLE_LABELS: Record<string, string> = {
  title: "Título",
  caption: "Subtítulo",
  cta: "Llamada a la acción",
  label: "Etiqueta",
};

export const KEYFRAME_REASON_LABELS: Record<string, string> = {
  shot: "Plano",
  hook: "Gancho",
  text: "Texto",
};

export const STYLE_APPLIED_FIELD_LABELS: Record<string, string> = {
  subtitle_style: "Estilo de subtítulos",
  subtitle_position: "Posición de subtítulos",
  subtitle_font: "Tipografía de subtítulos",
  subtitle_size: "Tamaño de subtítulos",
  subtitle_case: "Mayúsculas/minúsculas",
  subtitle_highlight_color: "Color de palabra activa",
  color: "Perfil y ajuste de color",
  hook: "Gancho inicial",
  cut_rhythm: "Ritmo de cortes",
  music: "Música y pulso",
  framing: "Encuadre",
  camera_movement: "Movimiento de cámara",
};

export function summarizeStyleProfile(profile: StyleProfile): string {
  const [minShot, maxShot] = profile.cutRhythm.targetShotSec;
  const parts = [
    `Planos ${formatDecimal(minShot)}–${formatDecimal(maxShot)} s`,
    COLOR_PRESET_LABELS[profile.color.preset],
    SUBTITLE_STYLE_LABELS[profile.subtitles.style],
  ];
  if (profile.music.bpmRange) {
    parts.push(`${Math.round(profile.music.bpmRange[0])}–${Math.round(profile.music.bpmRange[1])} BPM`);
  }
  return parts.join(" · ");
}
