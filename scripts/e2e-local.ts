// Real local E2E through the MCP tools (same calls an agent makes): import → prepare → preview.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "@mos/mcp";

const [a, b] = InMemoryTransport.createLinkedPair();
await createServer().connect(a);
const c = new Client({ name: "e2e", version: "0" });
await c.connect(b);
const call = async (name: string, args: Record<string, unknown> = {}) => {
  const r = await c.callTool({ name, arguments: { business: "fuoco-lento", ...args } });
  if (r.isError) throw new Error(`${name}: ${(r.content as { text: string }[])[0]?.text}`);
  return r.structuredContent as any;
};
const wait = async (ids: string[]) => {
  for (;;) {
    const r = await call("wait_for_jobs", { jobIds: ids, seconds: 50 });
    console.log("  ", r.jobs.map((j: any) => `${j.type}:${j.status}:${Math.round(j.progress * 100)}%`).join(" "));
    if (r.done) {
      const failed = r.jobs.find((j: any) => j.status !== "completed");
      if (failed) throw new Error(`${failed.type}: ${failed.error?.message ?? failed.status}`);
      return r.jobs;
    }
  }
};
const t0 = Date.now();
const imp = await call("import_media", { folder: "C:/Users/Aldea/Desktop/0112", files: ["IMG_1810.MOV", "IMG_1811.MOV"] });
await wait([imp.jobId]);
const media = await call("list_media", { kind: "video" });
console.log("assets:", media.assets.map((x: any) => `${x.file} ${x.durationSec?.toFixed(1)}s ${x.size} hdr=${x.hdr}`));
const ids = media.assets.map((x: any) => x.id);
const prep = await call("prepare_media", { assetIds: ids, steps: ["contact_sheet", "transcribe"], language: "it" });
await wait(prep.jobs.map((j: any) => j.jobId));
const a1810 = media.assets.find((x: any) => x.file === "IMG_1810.MOV");
const a1811 = media.assets.find((x: any) => x.file === "IMG_1811.MOV");
const biz = await call("get_business");
const cmp = await call("create_campaign", { title: "Prueba E2E", objective: "Validar el pipeline local" });
const cnt = await call("create_content", { campaignId: cmp.id, kind: "reel", title: "Prueba: masa y horno", platforms: ["instagram"] });
const plan = {
  title: "Prueba: masa y horno",
  format: "9:16",
  clips: [
    { assetId: a1810.id, start: 216.75, end: 219.35, crop: "center", keepAudio: true, note: "la pizza entra al horno" },
    { assetId: a1810.id, start: 32.9, end: 47.15, crop: "center", keepAudio: true, note: "presenta las dos pizzas" },
    { assetId: a1810.id, start: 224.2, end: 235.05, crop: "center", keepAudio: true, note: "explica el giro junto al horno" },
    { assetId: a1811.id, start: 38.85, end: 41.25, crop: "center", keepAudio: true, note: "la pizza cocida" },
  ],
  subtitles: { enabled: true, language: "it", style: "karaoke", position: "bottom", activeWordColor: "#E53935" },
  closingCard: { enabled: true, durationSec: 3 },
  colorProfile: "natural",
  rulesApplied: biz.activeRules.filter((r: any) => r.scope === "video" || r.scope === "all").map((r: any) => r.id),
  requireNarrationContinuity: true,
};
const rp = await call("render_preview", { contentId: cnt.id, plan });
await wait([rp.jobId]);
const content = await call("get_content", { contentId: cnt.id });
const rev = content.revisions.at(-1);
console.log("preview:", rev.preview?.path, rev.preview?.width + "x" + rev.preview?.height, rev.preview?.durationSec, "s encoder:", rev.preview?.encoder, "qa:", rev.preview?.qa?.passed);
console.log("qa checks:", rev.preview?.qa?.checks.map((x: any) => `${x.name}=${x.passed}`).join(", "));
const snap = await call("get_panel_snapshot", { focusContentId: cnt.id });
console.log("panel video:", snap.setSnapshot.contents[0]?.videoFile, "storyboards:", snap.upsertContents[0]?.storyboardFiles.length);
console.log(`total ${((Date.now() - t0) / 1000).toFixed(0)} s`);
process.exit(0);
