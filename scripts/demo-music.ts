import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { parseEnv } from "node:util";
import type { EditPlan } from "@mos/schemas";
import type { Workspace } from "@mos/workspace";

type Track = { id: string; hasVocals?: boolean; isPreviewOnly?: boolean; length?: number };

export async function demoMusic(ws: Workspace): Promise<EditPlan["music"]> {
  const { music } = (await ws.preferences()).editing;
  if (!music.enabled || music.source !== "epidemic") return;
  const path = "music/demo-epidemic.mp3";
  const mix = { source: "local", trackRef: path, gainDb: -22, duckUnderVoiceDb: music.duckUnderVoiceDb } as const;
  if (await access(ws.p(path)).then(() => true, () => false)) return mix;
  const envFile = process.env.MOS_DEMO_ENV ?? "C:/Users/Aldea/Desktop/Deskathon/.env";
  const key = process.env.EPIDEMIC_SOUND_API_KEY ??
    parseEnv(await readFile(envFile, "utf8").catch(() => "")).EPIDEMIC_SOUND_API_KEY;
  if (!key) {
    console.log("Música opcional · sin clave de Epidemic Sound");
    return;
  }
  const api = "https://api.epidemicsound.com";
  const headers = { Authorization: `Bearer ${key}`, Accept: "application/json" };
  const request = (path: string) => fetch(api + path, { headers, redirect: "error", signal: AbortSignal.timeout(15_000) });
  let operation = "búsqueda";
  try {
    const query = new URLSearchParams({ term: "Italian accordion mandolin", vocalType: "NONE", limit: "20" });
    const search = await request(`/v0/tracks/search?${query}`);
    if (!search.ok) {
      console.log(`Música opcional · Epidemic Sound HTTP ${search.status} (${operation})`);
      return;
    }
    const { tracks } = await search.json() as { tracks?: Track[] };
    const candidate = tracks?.find(({ id, hasVocals, isPreviewOnly, length }) =>
      /^[a-z0-9-]+$/i.test(id) && hasVocals !== true && isPreviewOnly !== true && (length ?? 0) >= 35);
    if (!candidate) {
      console.log("Música opcional · Epidemic Sound no devolvió una pista instrumental descargable");
      return;
    }
    operation = "descarga";
    const download = await request(`/v0/tracks/${candidate.id}/download?format=mp3&quality=normal`);
    if (!download.ok) {
      console.log(`Música opcional · Epidemic Sound HTTP ${download.status} (${operation})`);
      return;
    }
    const { url } = await download.json() as { url: string };
    if (new URL(url).protocol !== "https:") throw new Error("Invalid media URL");
    const audio = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!audio.ok) {
      console.log(`Música opcional · CDN de Epidemic Sound HTTP ${audio.status}`);
      return;
    }
    await mkdir(ws.p("music"), { recursive: true });
    await writeFile(ws.p(path), Buffer.from(await audio.arrayBuffer()), { flag: "wx" });
    console.log("Música de Epidemic Sound · volumen atenuado bajo la voz");
    return mix;
  } catch {
    console.log(`Música opcional · no se pudo completar la ${operation} en Epidemic Sound`);
  }
}
