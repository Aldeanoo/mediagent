import { readFile, mkdir, writeFile } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";
import { expect, test } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Workspace } from "@mos/workspace";
import { importFiles } from "@mos/core";
import { StyleVisualAnalysis } from "@mos/schemas";

const fixture = process.env.MOS_STYLE_REAL_FIXTURE;
const phase = process.env.MOS_STYLE_REAL_PHASE ?? "full";
const testReal = fixture ? test : test.skip;

testReal("real footage through MCP, reference analysis and style QA", async () => {
  const dir = resolve(fixture!);
  const referenceFile = join(dir, "reference.mp4");
  const workspaceRoot = join(dir, "workspace");
  const business = "reference-bench";
  process.env.MOS_WORKSPACES_DIR = workspaceRoot;
  process.env.MOS_IMPORT_ROOTS = dir;
  process.env.MOS_WHISPER_DEVICE ??= "cpu";
  const { createServer } = await import("../src/server.ts");
  const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
  const server = createServer();
  const client = new Client({ name: "reference-bench", version: "1" });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: { business, ...args } }, undefined, { timeout: 100_000 });
    expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
    return result.structuredContent as Record<string, any>;
  };
  const wait = async (jobId: string) => {
    for (let attempt = 0; attempt < 20; attempt++) {
      const { jobs } = await call("wait_for_jobs", { jobIds: [jobId], seconds: 30 });
      if (jobs[0].status === "completed" || jobs[0].status === "review") return jobs[0];
      expect(jobs[0].status, JSON.stringify(jobs[0].error)).not.toBe("failed");
    }
    throw new Error("La tarea no terminó en 10 minutos.");
  };
  try {
    let measured: Record<string, any>;
    if (phase !== "render") {
      await mkdir(workspaceRoot, { recursive: true });
      await Workspace.create({ business: { slug: business, name: "Medición de estilo", languages: { ui: "es", content: "it" } } as never }, workspaceRoot);
      const start = performance.now();
      const { referenceId, jobId } = await call("add_style_reference", {
        filePath: referenceFile, userBrief: "Imita el ritmo de los cortes al pulso y el tono de cocina.",
      });
      const job = await wait(jobId);
      measured = await call("get_style_reference", { referenceId });
      expect(measured.status).toBe("awaiting_visual");
      expect(measured.visualFilesAvailable).toBe(true);
      expect(measured.metrics.shotStats.count).toBe(3);
      expect(measured.metrics.shots.rows[1][0]).toBeCloseTo(2, 1);
      expect(measured.metrics.shots.rows[2][0]).toBeCloseTo(3.5, 1);
      expect(measured.metrics.audio.bpm).toBeCloseTo(120, 0);
      expect(measured.metrics.audio.cutOnBeatRatio).toBe(1);
      await writeFile(join(dir, "measurement.json"), JSON.stringify({ ...measured, analysisWallSec: (performance.now() - start) / 1000,
        analysisWorkerSec: job.result.processingSeconds, nodeMaxRssKiB: process.resourceUsage().maxRSS }, null, 2));
      if (phase === "analyse") return;
    } else {
      const saved = JSON.parse(await readFile(join(dir, "measurement.json"), "utf8"));
      measured = await call("get_style_reference", { referenceId: saved.id });
    }
    const visual = StyleVisualAnalysis.parse(JSON.parse(await readFile(join(dir, "visual.json"), "utf8")));
    const start = performance.now();
    const cachedStart = performance.now();
    const duplicate = await call("add_style_reference", { filePath: referenceFile, userBrief: "Comprueba la recuperación por SHA-256." });
    const cachedJob = await wait(duplicate.jobId);
    const cached = await call("get_style_reference", { referenceId: duplicate.referenceId });
    expect(cached.metrics).toEqual(measured.metrics);
    expect(cached.contactSheetPath).not.toBe(measured.contactSheetPath);
    await call("delete_style_reference", { referenceId: duplicate.referenceId });
    const cacheWallSec = (performance.now() - cachedStart) / 1000;
    const recorded = await call("record_style_analysis", { referenceId: measured.id, visual, expectedVersion: measured.version, name: "Ritmo de cocina" });
    const style = await call("save_business_style", { referenceId: recorded.referenceId, name: "Ritmo de cocina" });
    const ws = await Workspace.open(business);
    const media = join(dir, "IMG_1909.mp4");
    if (basename(media) === basename(referenceFile) || relative(dir, media).startsWith("..")) throw new Error("Se requiere metraje distinto.");
    await ws.addSource(dir);
    const { imported: [asset] } = await importFiles(ws, [media]);
    expect(asset).toBeDefined();
    const campaign = await call("create_campaign", { title: "Lote de prueba", objective: "Previsualizar un estilo" });
    const content = await call("create_content", { campaignId: campaign.id, title: "Prueba de estilo", kind: "reel" });
    await call("apply_style_to_content", { contentId: content.id, styleReferenceId: measured.id });
    const direct = await call("get_content", { contentId: content.id });
    expect(direct.style.referenceBeatTimesSec).toContain(2);
    await call("apply_style_to_content", { contentId: content.id, styleId: style.id });
    const renderStart = performance.now();
    const render = await call("render_preview", { contentId: content.id, plan: {
      title: "Prueba de estilo", clips: [
        { assetId: asset!.id, start: 0, end: 1.15 }, { assetId: asset!.id, start: 1.2, end: 2.25 },
      ],
      overlays: [{ text: "In cucina", start: 0, end: 1, position: "top" }],
    } });
    const job = await wait(render.jobId);
    const result = await call("get_content", { contentId: content.id });
    const rev = result.revisions.find((item: any) => item.id === render.revision.id);
    expect(rev.preview.qa.passed).toBe(true);
    expect(rev.preview.qa.checks.some((check: any) => check.name === "style_shot_lengths")).toBe(true);
    expect(rev.preview.qa.checks.find((check: any) => check.name === "style_color_warmth")).toMatchObject({ passed: true });
    expect(rev.editPlan.style.profile.name).toBe("Ritmo de cocina");
    await writeFile(join(dir, "render.json"), JSON.stringify({ processingSec: job.result.processingSeconds, renderSec: job.result.renderSeconds,
      wallSec: (performance.now() - start) / 1000, renderWallSec: (performance.now() - renderStart) / 1000,
      cacheWallSec, cacheWorkerSec: cachedJob.result.processingSeconds, maxRssKiB: process.resourceUsage().maxRSS,
      preview: rev.preview, plan: rev.editPlan }, null, 2));
  } finally {
    await client.close();
    await server.close();
    const { shutdownMediaWorkers } = await import("../../media-engine/src/index.ts");
    await shutdownMediaWorkers();
  }
}, 700_000);
