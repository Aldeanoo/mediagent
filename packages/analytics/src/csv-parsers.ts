import { createHash } from "node:crypto";
import {
  AnalyticsDailySnapshot,
  AnalyticsPostSnapshot,
  newId,
  type ContentItem,
  type CsvImportProvider,
  type SocialSnapshotProvider,
} from "@mos/schemas";
import { matchContentId } from "./match.ts";

export interface ParsedCsvResult {
  daily: AnalyticsDailySnapshot[];
  posts: AnalyticsPostSnapshot[];
  matchedContentCount: number;
  warnings: string[];
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function detectDelimiter(headerLine: string): string {
  let commas = 0;
  let semicolons = 0;
  let tabs = 0;
  let inQuotes = false;
  for (const ch of headerLine) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === ",") commas++;
      else if (ch === ";") semicolons++;
      else if (ch === "\t") tabs++;
    }
  }
  if (semicolons > commas && semicolons >= tabs) return ";";
  if (tabs > commas && tabs > semicolons) return "\t";
  return ",";
}

/** RFC-4180 compliant CSV parser supporting quotes, escaped quotes, CRLF/LF, and auto-delimiter. */
export function parseCsvTable(rawText: string): Array<Record<string, string>> {
  const text = stripBom(rawText).trim();
  if (!text) return [];
  const firstNewline = text.search(/\r?\n/);
  const firstLine = firstNewline === -1 ? text : text.slice(0, firstNewline);
  const delimiter = detectDelimiter(firstLine);

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = "";
      i++;
    } else if (ch === "\n") {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) rows.push(row);

  if (rows.length < 2) return [];
  const headers = rows[0]!;
  return rows.slice(1).map((cells) => {
    const record: Record<string, string> = {};
    for (let i = 0; i < headers.length; i++) {
      const key = headers[i];
      if (key) record[key] = cells[i] ?? "";
    }
    return record;
  });
}

function normalizeHeader(header: string): string {
  return header
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function getField(row: Record<string, string>, aliases: readonly string[]): string | undefined {
  const entries = Object.entries(row);
  for (const alias of aliases) {
    const target = normalizeHeader(alias);
    for (const [key, value] of entries) {
      if (normalizeHeader(key) === target && value.trim() !== "") {
        return value.trim();
      }
    }
  }
  // Fallback partial match for headers with units or suffixes (e.g. "Average watch time (s)")
  for (const alias of aliases) {
    const target = normalizeHeader(alias);
    for (const [key, value] of entries) {
      const normalized = normalizeHeader(key);
      if (normalized.includes(target) && value.trim() !== "") {
        return value.trim();
      }
    }
  }
  return undefined;
}

function parseNumber(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .replace(/%/g, "")
    .replace(/\s+/g, "")
    .replace(/(?<=\d),(?=\d{3}(?:\D|$))/g, "")
    .replace(/(?<=\d)\.(?=\d{3}(?:\D|$))/g, "")
    .replace(",", ".");
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return undefined;
  return num;
}

function parseIntMetric(raw: string | undefined): number | undefined {
  const n = parseNumber(raw);
  return n === undefined ? undefined : Math.round(n);
}

function parseDurationSec(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  const hms = trimmed.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:\.(\d+))?$/);
  if (hms) {
    const hours = Number(hms[1] ?? 0);
    const minutes = Number(hms[2] ?? 0);
    const seconds = Number(hms[3] ?? 0);
    return hours * 3600 + minutes * 60 + seconds;
  }
  const secMatch = trimmed.match(/^([\d.,]+)\s*s$/i);
  if (secMatch) return parseNumber(secMatch[1]);
  return parseNumber(trimmed);
}

function parsePct(raw: string | undefined): number | undefined {
  const n = parseNumber(raw);
  if (n === undefined) return undefined;
  const clamped = n <= 1 && raw && !raw.includes("%") && n > 0 ? n * 100 : n;
  return Math.min(100, Math.max(0, Math.round(clamped * 100) / 100));
}

function parseDate(raw: string | undefined): { iso?: string; day?: string } {
  if (!raw) return {};
  const trimmed = raw.trim();
  // YYYY-MM-DD
  const isoDay = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoDay) {
    const parsed = Date.parse(trimmed);
    return {
      day: `${isoDay[1]}-${isoDay[2]}-${isoDay[3]}`,
      iso: Number.isNaN(parsed) ? `${isoDay[1]}-${isoDay[2]}-${isoDay[3]}T12:00:00.000Z` : new Date(parsed).toISOString(),
    };
  }
  // DD/MM/YYYY or MM/DD/YYYY (Meta Business Suite uses MM/DD/YYYY HH:mm or DD/MM/YYYY HH:mm)
  const slash = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (slash) {
    const a = Number(slash[1]);
    const b = Number(slash[2]);
    const year = Number(slash[3]);
    const hour = Number(slash[4] ?? 12);
    const minute = Number(slash[5] ?? 0);
    const isDayFirst = a > 12;
    const month = isDayFirst ? b : a;
    const day = isDayFirst ? a : b;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const mm = String(month).padStart(2, "0");
      const dd = String(day).padStart(2, "0");
      const hh = String(hour).padStart(2, "0");
      const mi = String(minute).padStart(2, "0");
      return {
        day: `${year}-${mm}-${dd}`,
        iso: `${year}-${mm}-${dd}T${hh}:${mi}:00.000Z`,
      };
    }
  }
  const parsed = Date.parse(trimmed);
  if (!Number.isNaN(parsed)) {
    const d = new Date(parsed).toISOString();
    return { day: d.slice(0, 10), iso: d };
  }
  return {};
}

function stableExternalId(provider: string, seed: string): string {
  return `${provider}_${createHash("sha256").update(seed).digest("hex").slice(0, 16)}`;
}

function resolveMetaRowPlatform(
  requested: CsvImportProvider,
  row: Record<string, string>,
): SocialSnapshotProvider {
  if (requested === "instagram" || requested === "facebook") return requested;
  const rawPlatform = getField(row, ["Platform", "Plataforma", "Network", "Red", "Account type", "Post type", "Tipo de publicacion"]) ?? "";
  if (/facebook|fb/i.test(rawPlatform)) return "facebook";
  const url = getField(row, ["Permalink", "Enlace permanente", "URL", "Link"]) ?? "";
  if (/facebook\.com/i.test(url)) return "facebook";
  return "instagram";
}

function rollupDailyFromPosts(
  businessId: string,
  posts: AnalyticsPostSnapshot[],
  capturedAt: string,
): AnalyticsDailySnapshot[] {
  const buckets = new Map<
    string,
    {
      provider: SocialSnapshotProvider;
      date: string;
      reach: number;
      impressions: number;
      views: number;
      interactions: number;
      likes: number;
      comments: number;
      shares: number;
      saves: number;
      retentionSum: number;
      retentionCount: number;
    }
  >();

  for (const post of posts) {
    const date = (post.publishedAt ?? capturedAt).slice(0, 10);
    const key = `${post.provider}:${date}`;
    const bucket = buckets.get(key) ?? {
      provider: post.provider,
      date,
      reach: 0,
      impressions: 0,
      views: 0,
      interactions: 0,
      likes: 0,
      comments: 0,
      shares: 0,
      saves: 0,
      retentionSum: 0,
      retentionCount: 0,
    };
    bucket.reach += post.reach ?? 0;
    bucket.impressions += post.impressions ?? 0;
    bucket.views += post.views ?? 0;
    bucket.interactions += post.interactions ?? 0;
    bucket.likes += post.likes ?? 0;
    bucket.comments += post.comments ?? 0;
    bucket.shares += post.shares ?? 0;
    bucket.saves += post.saves ?? 0;
    if (post.retentionPct !== undefined) {
      bucket.retentionSum += post.retentionPct;
      bucket.retentionCount += 1;
    }
    buckets.set(key, bucket);
  }

  return [...buckets.values()].map((b) =>
    AnalyticsDailySnapshot.parse({
      id: newId("snapshot"),
      businessId,
      provider: b.provider,
      source: "csv_import",
      date: b.date,
      reach: b.reach,
      impressions: b.impressions,
      views: b.views,
      interactions: b.interactions,
      likes: b.likes,
      comments: b.comments,
      shares: b.shares,
      saves: b.saves,
      retentionPct: b.retentionCount > 0 ? Math.round((b.retentionSum / b.retentionCount) * 100) / 100 : undefined,
      capturedAt,
    }),
  );
}

/**
 * Parses native CSV exports from Meta Business Suite (Instagram / Facebook),
 * TikTok Studio, or YouTube Studio into normalized daily & per-post snapshots.
 */
export function parseNativeAnalyticsCsv(params: {
  businessId: string;
  provider: CsvImportProvider;
  csv: string;
  contents?: ContentItem[];
  now?: Date;
}): ParsedCsvResult {
  const rows = parseCsvTable(params.csv);
  const warnings: string[] = [];
  if (rows.length === 0) {
    throw new Error("El archivo CSV no contiene filas de datos válidas. Exporta una tabla desde Meta Business Suite, TikTok Studio o YouTube Studio.");
  }

  const capturedAt = (params.now ?? new Date()).toISOString();
  const posts: AnalyticsPostSnapshot[] = [];
  const explicitDaily: AnalyticsDailySnapshot[] = [];
  let matchedContentCount = 0;

  if (params.provider === "meta" || params.provider === "instagram" || params.provider === "facebook") {
    for (const [index, row] of rows.entries()) {
      const platform = resolveMetaRowPlatform(params.provider, row);
      const externalIdRaw = getField(row, ["Post ID", "Identificador de la publicacion", "ID de publicacion", "Content ID"]);
      const titleRaw = getField(row, ["Title", "Description", "Descripcion", "Titulo", "Caption", "Texto"]);
      const url = getField(row, ["Permalink", "Enlace permanente", "URL", "Link"]);
      const dateRaw = getField(row, ["Publish time", "Hora de publicacion", "Date", "Fecha"]);
      const { iso: publishedAt, day } = parseDate(dateRaw);

      const reach = parseIntMetric(getField(row, ["Reach", "Alcance", "Accounts reached", "Cuentas alcanzadas"]));
      const impressions = parseIntMetric(getField(row, ["Impressions", "Impresiones"]));
      const views = parseIntMetric(
        getField(row, ["Views", "Visualizaciones", "Plays", "Reproducciones", "3-second video views", "Reproducciones de video de 3 segundos"]),
      );
      const likes = parseIntMetric(getField(row, ["Likes", "Reactions", "Me gusta", "Reacciones", "Likes and reactions"]));
      const comments = parseIntMetric(getField(row, ["Comments", "Comentarios"]));
      const shares = parseIntMetric(getField(row, ["Shares", "Veces que se ha compartido", "Compartidos"]));
      const saves = parseIntMetric(getField(row, ["Saves", "Veces que se ha guardado", "Guardados"]));
      const followers = parseIntMetric(getField(row, ["Followers", "Seguidores", "Follows"]));
      const retentionPct = parsePct(getField(row, ["Retention", "Retencion", "Completion rate", "Porcentaje visto"]));
      const avgWatchSec = parseDurationSec(getField(row, ["Average watch time", "Tiempo medio de reproduccion", "Seconds viewed"]));

      const hasAnyMetric =
        reach !== undefined ||
        impressions !== undefined ||
        views !== undefined ||
        likes !== undefined ||
        comments !== undefined ||
        shares !== undefined ||
        saves !== undefined ||
        followers !== undefined;

      if (!hasAnyMetric) continue;

      const interactions = (likes ?? 0) + (comments ?? 0) + (shares ?? 0) + (saves ?? 0);

      // Daily-only export row (no post ID and no title, just Date + metrics)
      if (!externalIdRaw && !titleRaw && day) {
        explicitDaily.push(
          AnalyticsDailySnapshot.parse({
            id: newId("snapshot"),
            businessId: params.businessId,
            provider: platform,
            source: "csv_import",
            date: day,
            followers,
            reach,
            impressions,
            views,
            interactions,
            likes,
            comments,
            shares,
            saves,
            retentionPct,
            capturedAt,
          }),
        );
        continue;
      }

      const title = (titleRaw || `Publicación ${index + 1}`).split(/\r?\n/)[0]!.slice(0, 140);
      const externalId = externalIdRaw || stableExternalId(platform, `${title}:${publishedAt ?? index}`);
      const contentId = matchContentId(titleRaw ?? title, params.contents);
      if (contentId) matchedContentCount++;

      posts.push(
        AnalyticsPostSnapshot.parse({
          id: newId("snapshot"),
          businessId: params.businessId,
          contentId,
          provider: platform,
          source: "csv_import",
          externalId,
          title,
          url,
          publishedAt,
          reach,
          impressions,
          views: views ?? impressions ?? reach,
          interactions,
          likes,
          comments,
          shares,
          saves,
          retentionPct,
          avgWatchSec,
          capturedAt,
        }),
      );
    }
  } else if (params.provider === "tiktok") {
    for (const [index, row] of rows.entries()) {
      const dateRaw = getField(row, ["Date", "Fecha", "Post time", "Publish time", "Hora de publicacion", "Create time"]);
      const { iso: publishedAt, day } = parseDate(dateRaw);
      const externalIdRaw = getField(row, ["Video ID", "ID de video", "Content ID"]);
      const url = getField(row, ["Video link", "Enlace del video", "Link", "URL", "Video URL"]);
      const titleRaw = getField(row, ["Video title", "Titulo del video", "Title", "Caption", "Descripcion", "Description", "Video description"]);

      const views = parseIntMetric(getField(row, ["Video views", "Visualizaciones de video", "Views", "Visualizaciones", "Reproducciones"]));
      const reach = parseIntMetric(getField(row, ["Reached audience", "Reach", "Alcance", "Total viewers", "Espectadores totales"]));
      const likes = parseIntMetric(getField(row, ["Likes", "Me gusta"]));
      const comments = parseIntMetric(getField(row, ["Comments", "Comentarios"]));
      const shares = parseIntMetric(getField(row, ["Shares", "Veces compartido", "Compartidos"]));
      const saves = parseIntMetric(getField(row, ["Saves", "Favorites", "Guardados", "Favoritos"]));
      const followers = parseIntMetric(getField(row, ["Followers", "Seguidores", "Total followers", "New followers", "Net followers", "Nuevos seguidores"]));
      const retentionPct = parsePct(
        getField(row, ["Watched full video", "Vieron el video completo", "Retention", "Retencion", "Average watched %"]),
      );
      const avgWatchSec = parseDurationSec(
        getField(row, ["Average watch time", "Tiempo medio de visualizacion", "Tiempo promedio de reproduccion"]),
      );

      const hasAnyMetric =
        views !== undefined ||
        reach !== undefined ||
        likes !== undefined ||
        comments !== undefined ||
        shares !== undefined ||
        followers !== undefined;

      if (!hasAnyMetric) continue;
      const interactions = (likes ?? 0) + (comments ?? 0) + (shares ?? 0) + (saves ?? 0);

      if (!externalIdRaw && !titleRaw && !url && day) {
        explicitDaily.push(
          AnalyticsDailySnapshot.parse({
            id: newId("snapshot"),
            businessId: params.businessId,
            provider: "tiktok",
            source: "csv_import",
            date: day,
            followers,
            reach,
            views,
            interactions,
            likes,
            comments,
            shares,
            saves,
            retentionPct,
            capturedAt,
          }),
        );
        continue;
      }

      const title = (titleRaw || `TikTok ${index + 1}`).split(/\r?\n/)[0]!.slice(0, 140);
      const idFromUrl = url?.match(/\/video\/(\d+)/)?.[1];
      const externalId = externalIdRaw || idFromUrl || stableExternalId("tiktok", `${title}:${publishedAt ?? index}`);
      const contentId = matchContentId(titleRaw ?? title, params.contents);
      if (contentId) matchedContentCount++;

      posts.push(
        AnalyticsPostSnapshot.parse({
          id: newId("snapshot"),
          businessId: params.businessId,
          contentId,
          provider: "tiktok",
          source: "csv_import",
          externalId,
          title,
          url,
          publishedAt,
          reach,
          views,
          interactions,
          likes,
          comments,
          shares,
          saves,
          retentionPct,
          avgWatchSec,
          capturedAt,
        }),
      );
    }
  } else if (params.provider === "youtube") {
    for (const [index, row] of rows.entries()) {
      const contentCol = getField(row, ["Content", "Contenido", "Video ID", "ID del video"]);
      // Skip YouTube Studio's summary "Total" row
      if (contentCol && /^total$/i.test(contentCol)) continue;

      const titleRaw = getField(row, ["Video title", "Titulo del video", "Title", "Titulo"]);
      const dateRaw = getField(row, ["Video publish time", "Hora de publicacion del video", "Date", "Fecha"]);
      const { iso: publishedAt, day } = parseDate(dateRaw);

      const views = parseIntMetric(getField(row, ["Views", "Visualizaciones", "Vistas"]));
      const impressions = parseIntMetric(getField(row, ["Impressions", "Impresiones"]));
      const likes = parseIntMetric(getField(row, ["Likes", "Me gusta"]));
      const comments = parseIntMetric(getField(row, ["Comments", "Comentarios", "Comments added"]));
      const shares = parseIntMetric(getField(row, ["Shares", "Veces compartido", "Compartidos"]));
      const followers = parseIntMetric(getField(row, ["Subscribers", "Suscriptores"]));
      const retentionPct = parsePct(
        getField(row, ["Average percentage viewed", "Porcentaje medio visto", "Porcentaje promedio visto", "Retention"]),
      );
      const avgWatchSec = parseDurationSec(
        getField(row, ["Average view duration", "Duracion media de las visualizaciones", "Duracion promedio de vistas"]),
      );

      const hasAnyMetric =
        views !== undefined ||
        impressions !== undefined ||
        likes !== undefined ||
        comments !== undefined ||
        followers !== undefined;

      if (!hasAnyMetric) continue;
      const interactions = (likes ?? 0) + (comments ?? 0) + (shares ?? 0);

      if (!contentCol && !titleRaw && day) {
        explicitDaily.push(
          AnalyticsDailySnapshot.parse({
            id: newId("snapshot"),
            businessId: params.businessId,
            provider: "youtube",
            source: "csv_import",
            date: day,
            followers,
            impressions,
            views,
            interactions,
            likes,
            comments,
            shares,
            retentionPct,
            capturedAt,
          }),
        );
        continue;
      }

      const title = (titleRaw || contentCol || `YouTube ${index + 1}`).split(/\r?\n/)[0]!.slice(0, 140);
      const externalId = contentCol || stableExternalId("youtube", `${title}:${publishedAt ?? index}`);
      const url = contentCol && /^[a-zA-Z0-9_-]{11}$/.test(contentCol)
        ? `https://www.youtube.com/watch?v=${contentCol}`
        : undefined;
      const contentId = matchContentId(titleRaw ?? title, params.contents);
      if (contentId) matchedContentCount++;

      posts.push(
        AnalyticsPostSnapshot.parse({
          id: newId("snapshot"),
          businessId: params.businessId,
          contentId,
          provider: "youtube",
          source: "csv_import",
          externalId,
          title,
          url,
          publishedAt,
          impressions,
          views,
          interactions,
          likes,
          comments,
          shares,
          retentionPct,
          avgWatchSec,
          capturedAt,
        }),
      );
    }
  }

  if (posts.length === 0 && explicitDaily.length === 0) {
    throw new Error(
      "No se reconocieron columnas de métricas compatibles en este CSV. Comprueba que corresponde a una exportación de Meta Business Suite, TikTok Studio o YouTube Studio.",
    );
  }

  const daily = explicitDaily.length > 0 ? explicitDaily : rollupDailyFromPosts(params.businessId, posts, capturedAt);
  if (posts.length > 0 && matchedContentCount === 0 && (params.contents?.length ?? 0) > 0) {
    warnings.push("Ninguna publicación coincidió automáticamente por título con las piezas actuales de Content Studio.");
  }

  return {
    daily,
    posts,
    matchedContentCount,
    warnings,
  };
}
