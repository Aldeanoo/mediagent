import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { access, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "@mos/mcp";
import { EditPlan, Transcript, type ContentItem, type Deliverable, type Job, type MediaAsset, type PanelContentCard, type PanelSnapshotInput, type Revision, type StyleRule } from "@mos/schemas";
import { Workspace, type BusinessBundle } from "@mos/workspace";
import { demoMusic } from "./demo-music.ts";
import { observations } from "./demo-observations.ts";

type JobView = Pick<Job, "type" | "status" | "error" | "result" | "progress"> & { jobId: string };
const slug = "fuoco-lento";
const folder = resolve(process.env.MOS_DEMO_FOOTAGE ?? "C:/Users/Aldea/Desktop/0112");
const files = Array.from({ length: 12 }, (_, i) => `IMG_${1810 + i}.MOV`);
const steps = ["proxy", "contact_sheet", "transcribe"] as const;
const campaignTitle = "Demo 0112 · Del banco al horno";
const reelTitle = "Dal banco al forno";
const feedback = "El gancho es lento, empieza con la pizza entrando al horno.";
const ruleText = "En los reels de proceso de pizza, abrir con la pizza entrando al horno en los primeros tres segundos cuando el lote incluya ese plano.";
const through = process.argv[2] ?? "final";
process.env.MOS_DEMO_ENV ??= resolve(import.meta.dirname, "../.env");
const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
const server = createServer();
const client = new Client({ name: "e2e-demo", version: "1" });
type PanelTransport = { setSnapshot: PanelSnapshotInput; upsertContents: PanelContentCard[] };
type Submission = JobView & { revision: Pick<Revision, "id" | "number"> };

async function call<T = unknown>(name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: { business: slug, ...args } }, undefined, { timeout: 65_000 });
  if (result.isError) throw new Error(`${name}: ${JSON.stringify(result.content)}`);
  if (name === "get_panel_snapshot") assert(Buffer.byteLength(JSON.stringify(result)) <= 64_000);
  assert(result.structuredContent, `${name}: falta la respuesta estructurada`);
  return result.structuredContent as T;
}

async function wait(jobs: JobView[]) {
  const jobIds = jobs.map(({ jobId }) => jobId);
  const deadline = Date.now() + 30 * 60_000;
  const retried = new Set<string>();
  for (;;) {
    const state = await call<{ done: boolean; jobs: JobView[] }>("wait_for_jobs", { jobIds, seconds: 45 });
    if (state.done) {
      const retryable = state.jobs.filter((job) => job.status === "failed" && job.error?.retryable && !retried.has(job.jobId));
      if (retryable.length && Date.now() < deadline) {
        for (const job of retryable) {
          retried.add(job.jobId);
          await call("retry_job", { jobId: job.jobId });
        }
        continue;
      }
      for (const job of state.jobs) assert.equal(job.status, "completed", `${job.type} ${job.jobId}: ${job.error?.message}`);
      return state.jobs;
    }
    assert(Date.now() < deadline, "La cola de la demo sigue activa después de 30 minutos");
    const active = state.jobs.find(({ status }) => status === "processing");
    console.log(`  ${state.jobs.filter(({ status }) => status === "completed").length}/${jobIds.length} tareas listas${active ? ` · ${active.type} ${Math.round(active.progress * 100)} %` : ""}`);
  }
}

async function prepare(ws: Workspace) {
  const started = performance.now();
  await call("add_source_folder", { path: folder, label: "Lote cocina 0112" });
  const imported = await call<JobView>("import_media", { folder, files });
  const [importJob] = await wait([imported]);
  assert.deepEqual(importJob?.result?.skipped, []);
  const inventory = (await ws.assets()).filter((a) => files.includes(a.fileName) && a.originalPath && resolve(a.originalPath) === resolve(folder, a.fileName));
  assert.equal(inventory.length, files.length);
  console.log(`${inventory.length} tomas · ${inventory.reduce((total, a) => total + (a.probe.durationSec ?? 0), 0).toFixed(1)} s de material · importación ${imported.status === "completed" ? "reutilizada" : "en"} ${((performance.now() - started) / 1000).toFixed(1)} s`);

  const prepStarted = performance.now();
  const { jobs } = await call<{ jobs: JobView[] }>("prepare_media", { assetIds: inventory.map((a) => a.id), steps, language: "it" });
  const results = await wait(jobs);
  const prepared = await Promise.all(inventory.map((a) => ws.asset(a.id)));
  for (const asset of prepared) {
    const { proxyPath, contactSheetPath } = asset.derived;
    for (const path of [proxyPath, contactSheetPath]) {
      assert(path, `Falta un derivado de ${asset.fileName}`);
      await access(ws.p(path));
    }
    assert(await ws.transcript(asset.id, { language: "it" }), `Falta la transcripción italiana de ${asset.fileName}`);
  }
  assert.equal(jobs.length, files.length * steps.length);
  console.log(`Preparación · ${prepared.length} proxies, hojas y transcripciones · ${((performance.now() - prepStarted) / 1000).toFixed(1)} s de espera${jobs.every((j) => j.status === "completed") ? " (reutilizada)" : ""}`);
  if (results.every((j) => typeof j.result?.processingSeconds === "number")) {
    const timing = steps.map((step) => {
      const seconds = results.filter((j) => j.type === step).reduce((sum, j) => sum + Number(j.result?.processingSeconds), 0);
      return `${step} ${seconds.toFixed(1)} s`;
    });
    console.log(`Cómputo acumulado · ${timing.join(" · ")}`);
  }
  return prepared;
}

async function analyze(inventory: MediaAsset[]) {
  for (const asset of inventory) {
    const observation = observations[asset.fileName];
    assert(observation, `No hay observaciones para ${asset.fileName}`);
    const { sha256, analysis } = observation;
    assert.equal(asset.sha256, sha256, `La observación corresponde a otra toma: ${asset.fileName}`);
    if (asset.analysis) {
      const { at: _at, by: _by, ...existing } = asset.analysis;
      assert.deepEqual(existing, analysis, `Ya hay otro análisis para ${asset.fileName}`);
    } else {
      const sheet = await client.callTool({ name: "get_contact_sheet", arguments: { business: slug, assetId: asset.id } });
      assert(!sheet.isError && Array.isArray(sheet.content) && sheet.content.some((block) => block.type === "image" && block.mimeType === "image/jpeg"));
      const saved = await call<MediaAsset>("record_media_analysis", { assetId: asset.id, analysis });
      assert.equal(saved.analysis?.by, "agent");
      assert.equal(saved.analysis.description, analysis.description);
    }
  }
  const { assets } = await call<{ assets: Array<{ id: string }> }>("list_media", { analyzed: true, limit: 500 });
  assert(inventory.every(({ id }) => assets.some((a) => a.id === id)));
  console.log(`Inventario · ${inventory.length} análisis visuales guardados`);
}

async function reelPlan(assets: MediaAsset[], music: EditPlan["music"], learned?: StyleRule) {
  const { business, preferences: { editing }, activeRules } = await call<BusinessBundle & { activeRules: StyleRule[] }>("get_business");
  const asset = (file: string) => {
    const value = assets.find((a) => a.fileName === file);
    assert(value);
    return value.id;
  };
  const dough = asset("IMG_1810.MOV");
  const baked = asset("IMG_1811.MOV");
  const transcript = Transcript.parse(await call("get_transcript", { assetId: dough, words: true }));
  assert.equal(transcript.language, business.languages.content);
  assert(transcript.words.length > 0);
  const clips = [
    { assetId: dough, start: 32.9, end: 47.15, note: "El pizzaiolo estira la masa y presenta las dos pizzas." },
    { assetId: dough, start: 224.2, end: 235.05, note: "Junto al horno, el pizzaiolo explica cuándo gira las pizzas." },
    { assetId: baked, start: 38.85, end: 41.25, note: "La pizza cocida, sobre el banco. Congelar el último fotograma para el cierre." },
  ];
  if (learned) clips.unshift({ assetId: dough, start: 216.75, end: 219.35, note: "Gancho aprendido: la pala mete la pizza cruda al horno." });
  const rules = activeRules.filter((rule) => rule.scope === "video" || rule.scope === "all");
  if (learned) assert(rules.some(({ id }) => id === learned.id));
  assert(editing.closingCard.enabled && editing.closingCard.assetPath, "Falta el cierre de marca en las preferencias de la demo");
  return EditPlan.parse({
    title: reelTitle, format: "9:16", fps: editing.fps, clips,
    subtitles: { ...editing.subtitles, language: business.languages.content },
    closingCard: editing.closingCard, colorProfile: editing.colorProfile, music,
    requireNarrationContinuity: true, rulesApplied: rules.map(({ id }) => id),
  });
}

async function publish(ws: Workspace, contentId: string, revision: Revision, deliverable: Deliverable) {
  const snapshot = await call<PanelTransport>("get_panel_snapshot", { focusContentId: contentId });
  const card = snapshot.setSnapshot.contents.find((item) => item.contentId === contentId);
  assert.equal(card?.revision, revision.number);
  assert(card?.videoFile);
  assert(card.videoFile.endsWith(`-r${revision.number}${deliverable.kind === "final" ? "-final" : ""}.mp4`));
  const panel = resolve(process.env.MOS_PANEL_DIR!);
  await access(resolve(panel, card.videoFile));
  const manifest = JSON.parse(await readFile(resolve(panel, "panel.json"), "utf8")) as { agent: { actions: unknown[] } };
  assert(manifest.agent.actions.length <= 16 && snapshot.upsertContents.length + 2 <= 16);
  const packageFiles = (await readdir(panel, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile());
  const sizes = await Promise.all(packageFiles.map((entry) => stat(resolve(entry.parentPath, entry.name))));
  const bytes = sizes.reduce((sum, file) => sum + file.size, 0);
  assert(bytes <= 20_000_000, `El paquete ocupa ${bytes} bytes`);
  const label = deliverable.kind === "final" ? "final" : `r${revision.number}`;
  await mkdir(ws.p("reports"), { recursive: true });
  const path = ws.p("reports", `demo-panel-${label}.json`);
  await writeFile(path, JSON.stringify(snapshot));
  console.log(`Panel ${label} · ${Buffer.byteLength(JSON.stringify(snapshot))} B de datos · ${manifest.agent.actions.length} acciones · ${(bytes / 1e6).toFixed(2)} MB · ${path}`);
}

async function checkDeliverable(ws: Workspace, deliverable: Deliverable | undefined, width: number) {
  assert(deliverable?.qa?.passed && deliverable.path && deliverable.durationSec);
  assert.equal(deliverable.width, width);
  assert.equal(deliverable.height, width === 720 ? 1280 : 1920);
  assert(deliverable.durationSec >= 25 && deliverable.durationSec <= 35);
  assert.equal(deliverable.qa.fileSha256, deliverable.sha256);
  for (const name of ["full_decode", "narration_words", "audio_encoded_words", "subtitle_content", "subtitle_timeline", "render_provenance"]) {
    assert(deliverable.qa.checks.some((check) => check.name === name && check.passed), `Falta el control ${name}`);
  }
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(ws.p(deliverable.path))) hash.update(chunk);
  assert.equal(hash.digest("hex"), deliverable.sha256);
  console.log(`${deliverable.kind} · ${deliverable.durationSec.toFixed(2)} s · ${deliverable.width}×${deliverable.height} · render ${deliverable.renderSeconds?.toFixed(1)} s · QA ${deliverable.qa.checks.filter((c) => c.passed).length}/${deliverable.qa.checks.length} · ${ws.p(deliverable.path)}`);
  return deliverable;
}

async function runReel(ws: Workspace, assets: MediaAsset[]) {
  const id = (await ws.campaigns()).find((c) => c.title === campaignTitle)?.id
    ?? (await call<{ id: string }>("create_campaign", { title: campaignTitle, objective: "Mostrar el oficio del pizzaiolo.", sourceAssetIds: assets.map((a) => a.id) })).id;
  const contentId = (await ws.contents(id)).find((c) => c.title === reelTitle)?.id
    ?? (await call<{ id: string }>("create_content", { campaignId: id, title: reelTitle, kind: "reel", platforms: ["instagram"], caption: "Dal banco al forno a legna: due pizze, un solo impasto." })).id;
  const getContent = () => call<{ content: ContentItem; revisions: Revision[] }>("get_content", { contentId });

  const preview = async (number: number, learned?: StyleRule, previousMusic?: EditPlan["music"]) => {
    let revision = (await getContent()).revisions.find((r) => r.number === number);
    if (!revision) {
      const music = learned ? previousMusic : process.env.MOS_DEMO_NO_MUSIC === "1" ? undefined : await demoMusic(ws);
      const plan = await reelPlan(assets, music, learned);
      const submitted = await call<Submission>("render_preview", { contentId, plan });
      assert.equal(submitted.revision.number, number);
      await wait([submitted]);
      revision = await ws.revision(contentId, submitted.revision.id);
    } else if (!revision.preview?.qa?.passed) {
      const job = (await ws.jobs()).findLast((j) => j.type === "render_preview" && j.input.revisionId === revision!.id);
      assert(job, `No hay tarea para la revisión ${number}`);
      await wait([{ ...job, jobId: job.id }]);
      revision = await ws.revision(contentId, revision.id);
    }
    revision = await ws.revision(contentId, revision.id);
    assert(revision.renderInputs, "La demo guardada es anterior a la verificación de insumos. Usa un espacio de demo recién preparado.");
    return { revision, deliverable: await checkDeliverable(ws, revision.preview, 720) };
  };

  const first = await preview(1);
  if ((await ws.content(contentId)).currentRevisionId === first.revision.id) await publish(ws, contentId, first.revision, first.deliverable);
  if (through === "preview") return;
  const existing = (await ws.preferences()).rules.find((r) => r.source.kind === "correction" && r.source.revisionId === first.revision.id
    && r.text === ruleText && first.revision.learnedRuleIds.includes(r.id));
  const learned = existing ?? (await call<{ rule: StyleRule }>("request_changes", { contentId, revisionId: first.revision.id, feedback, learnRule: true, ruleText })).rule;
  assert(learned.source.kind === "correction");
  assert.equal(learned.source.feedback, feedback);
  const corrected = await ws.revision(contentId, first.revision.id);
  assert(corrected.learnedRuleIds.includes(learned.id));
  console.log(`Regla aprendida · ${learned.id}`);

  const second = await preview(2, learned, first.revision.editPlan?.music);
  assert(second.revision.editPlan?.rulesApplied.includes(learned.id));
  assert.notEqual(first.deliverable.path, second.deliverable.path);
  assert.equal((await ws.revision(contentId, first.revision.id)).preview?.sha256, first.deliverable.sha256);
  if (!(await ws.content(contentId)).approvedRevisionId) await publish(ws, contentId, second.revision, second.deliverable);
  if (through === "correction") return;
  await call("approve_revision", { contentId, revisionId: second.revision.id });
  const finalJob = await call<JobView>("render_final", { contentId });
  await wait([finalJob]);
  const { content, revisions } = await getContent();
  const revision = revisions.find(({ id }) => id === second.revision.id);
  assert(revision);
  assert.deepEqual((await ws.revision(contentId, revision.id)).renderInputs, second.revision.renderInputs);
  const final = await checkDeliverable(ws, revision.final, 1080);
  assert.equal(content.status, "final_ready");
  assert.notEqual(second.deliverable.path, final.path);
  await publish(ws, contentId, revision, final);
}

try {
  assert(["prepare", "preview", "correction", "final"].includes(through), "Usa prepare, preview, correction o final.");
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  const ws = await Workspace.open(slug);
  assert((await ws.business()).isExample, "La aprobación automática solo se ejecuta en el negocio ficticio de la demo");
  const assets = await prepare(ws);
  if (through !== "prepare") {
    await analyze(assets);
    await runReel(ws, assets);
  }
} finally {
  await client.close();
  await server.close();
}
