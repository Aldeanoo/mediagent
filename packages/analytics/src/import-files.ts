import { createHash } from "node:crypto";
import readXlsxFile, { readSheetNames } from "read-excel-file/node";
import type { AnalyticsFileImportBody, CsvImportProvider, ContentItem } from "@mos/schemas";
import { parseCsvTable, parseNativeAnalyticsCsv } from "./csv-parsers.ts";

type Summary = {
  fileName: string;
  provider?: CsvImportProvider;
  rows: number;
  posts: number;
  periodStart?: string;
  periodEnd?: string;
  warnings: string[];
};

function assertWorkbookSize(data: Buffer) {
  const end = data.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || data.length - end < 22) throw new Error("El archivo XLSX no es válido.");
  let directory = data.readUInt32LE(end + 16);
  const entries = data.readUInt16LE(end + 10);
  let total = 0;
  for (let index = 0; index < entries; index++) {
    if (directory + 46 > end || data.readUInt32LE(directory) !== 0x02014b50) throw new Error("El archivo XLSX no es válido.");
    total += data.readUInt32LE(directory + 24);
    if (total > 24 * 1024 ** 2) throw new Error("La hoja de cálculo descomprimida supera los 24 MB.");
    directory += 46 + data.readUInt16LE(directory + 28) + data.readUInt16LE(directory + 30) + data.readUInt16LE(directory + 32);
  }
}

function decodeCsv(data: Buffer) {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder("utf-16le").decode(data);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder("utf-16be").decode(data);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return new TextDecoder("windows-1252").decode(data);
  }
}

function normalized(value: string) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

function detectProvider(name: string, rows: Record<string, string>[], hint?: CsvImportProvider): CsvImportProvider | undefined {
  const filename = normalized(name);
  const headers = normalized(Object.keys(rows[0] ?? {}).join("|"));
  const sample = normalized(rows.slice(0, 50).flatMap((row) => Object.entries(row)
    .filter(([header]) => /platform|plataforma|network|url|link|permalink|enlace/i.test(header))
    .map(([, value]) => value)).join(" "));
  const instagram = /instagram/.test(filename) || /instagram\.com|\binstagram\b/.test(sample);
  const facebook = /facebook/.test(filename) || /facebook\.com|\bfacebook\b/.test(sample);
  if (instagram && facebook) return "meta";
  if (instagram) return "instagram";
  if (facebook) return "facebook";
  if (/youtube|table data|chart data|totals|datos de tabla|datos del grafico/.test(filename)
    || /video publish time|hora de publicacion del video|impressions click-through rate|watch time \(hours\)/.test(headers)) return "youtube";
  if (/tiktok/.test(filename) || /tiktok\.com/.test(sample)
    || /video views|watched full video|video link|alcanzaste a|reached audience|profile views/.test(headers)) return "tiktok";
  if (/post id|identificador de la publicacion|permalink|enlace permanente|meta business/.test(headers + filename)) return hint;
  return hint;
}

async function fileTables(name: string, data: Buffer) {
  if (/\.csv$/i.test(name)) return [{ name, csv: decodeCsv(data) }];
  if (!/\.xlsx$/i.test(name)) throw new Error("Selecciona un archivo CSV o XLSX.");
  assertWorkbookSize(data);
  const sheets = await readSheetNames(data);
  if (sheets.length > 12) throw new Error("Divide el XLSX en archivos de hasta 12 hojas.");
  return Promise.all(sheets.map(async (sheet) => {
    const rows = await readXlsxFile(data, { sheet });
    const csv = rows.map((row) => row.map((cell) => {
      const value = cell instanceof Date ? cell.toISOString() : String(cell ?? "");
      return '"' + value.replaceAll('"', '""') + '"';
    }).join(",")).join("\n");
    return { name: name + " " + sheet, csv };
  }));
}

function skipPreamble(csv: string) {
  const lines = csv.split(/\r?\n/);
  const header = lines.slice(0, 12).findIndex((line) =>
    /[,;\t]/.test(line) && /\b(date|fecha|content|contenido|post id|title|titulo|video id|platform|plataforma)\b/i.test(normalized(line)));
  return header > 0 ? lines.slice(header).join("\n") : csv;
}

function importId(...parts: string[]) {
  return "snp_" + createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 26).toUpperCase();
}

export async function parseAnalyticsFiles(businessId: string, body: AnalyticsFileImportBody, contents?: ContentItem[], now = new Date()) {
  let bytes = 0;
  const daily: ReturnType<typeof parseNativeAnalyticsCsv>["daily"] = [];
  const posts: ReturnType<typeof parseNativeAnalyticsCsv>["posts"] = [];
  const files: Summary[] = [];
  for (const file of body.files) {
    const data = Buffer.from(file.base64, "base64");
    bytes += data.length;
    if (bytes > 8 * 1024 ** 2) throw new Error("Los archivos seleccionados superan los 8 MB en total.");
    const summary: Summary = { fileName: file.name, rows: 0, posts: 0, warnings: [] };
    const dates: string[] = [];
    try {
      const tables = await fileTables(file.name, data);
      for (const table of tables) {
        const csv = skipPreamble(table.csv);
        const rows = parseCsvTable(csv);
        if (!rows.length) continue;
        const provider = detectProvider(table.name, rows, body.providerHint);
        if (!provider) {
          summary.warnings.push("No se pudo identificar la red. Puedes elegirla como ayuda y volver a revisar.");
          continue;
        }
        try {
          const parsed = parseNativeAnalyticsCsv({ businessId, csv, provider, contents, now });
          summary.provider = summary.provider && summary.provider !== provider ? "meta" : provider;
          summary.rows += rows.length;
          summary.posts += parsed.posts.length;
          summary.warnings.push(...parsed.warnings);
          dates.push(...parsed.daily.map((row) => row.date), ...parsed.posts.flatMap((row) => row.publishedAt ? [row.publishedAt.slice(0, 10)] : []));
          daily.push(...parsed.daily);
          posts.push(...parsed.posts);
        } catch (error) {
          summary.warnings.push(error instanceof Error ? error.message : "No se pudo leer la tabla.");
        }
      }
      if (!summary.rows && !summary.warnings.length) summary.warnings.push("El archivo no contiene datos.");
    } catch (error) {
      summary.warnings.push(error instanceof Error ? error.message : "No se pudo leer el archivo.");
    }
    dates.sort();
    files.push({ ...summary, periodStart: dates[0], periodEnd: dates.at(-1), warnings: [...new Set(summary.warnings)] });
  }
  const dailyByKey = new Map<string, (typeof daily)[number]>();
  for (const row of daily) {
    const id = importId(businessId, row.source, row.provider, row.date);
    const values = Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined));
    dailyByKey.set(id, { ...row, ...dailyByKey.get(id), ...values, id });
  }
  const postsByKey = new Map(posts.map((row) => {
    const id = importId(businessId, row.source, row.provider, row.externalId, row.capturedAt.slice(0, 10));
    return [id, { ...row, id }];
  }));
  return { files, daily: [...dailyByKey.values()], posts: [...postsByKey.values()] };
}
