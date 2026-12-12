import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Deliverable, EditPlan, LinkCompleteResponse, MAX_UPLOAD_BYTES, newId, websiteArchive } from "@mos/schemas";
import { Workspace, readJson } from "@mos/workspace";
import { createApiClient } from "../packages/sync/src/index.ts";
import { verifyInventoryUpload } from "./e2e-remote-upload.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const envFile = resolve(process.env.MOS_E2E_ENV_FILE ?? join(root, ".env"));
process.loadEnvFile(envFile);
const workspaceSource = resolve(process.env.MOS_DEMO_WORKSPACE ?? join(dirname(envFile), "workspaces", "fuoco-lento"));
const port = Number(process.env.MOS_E2E_PORT ?? 8787);
assert(Number.isInteger(port) && port > 0 && port <= 65535, "MOS_E2E_PORT debe ser un puerto válido.");
const apiUrl = "http://127.0.0.1:" + port;
const email = "demo+mos@example.com";
const marker = "marketing-os-remote-e2e";
const started = performance.now();
const exec = promisify(execFile);
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const { SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_STORAGE_BUCKET } = process.env;
assert(SUPABASE_URL && SUPABASE_ANON_KEY && SUPABASE_SERVICE_ROLE_KEY, "Faltan las credenciales de Supabase.");
const requireApi = createRequire(new URL("../apps/api/package.json", import.meta.url));
const { createClient } = requireApi("@supabase/supabase-js");
const auth = { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false };
const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth });
const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth });
const bucket = admin.storage.from(SUPABASE_STORAGE_BUCKET || "marketing-os");

async function fixtureObjects(prefix: string): Promise<string[]> {
  const { data, error } = await bucket.list(prefix);
  assert(!error, "No se pudieron enumerar los objetos de la prueba.");
  const objects: string[] = [];
  for (const entry of data) {
    const path = `${prefix}/${entry.name}`;
    if (entry.id) objects.push(path);
    else objects.push(...await fixtureObjects(path));
  }
  return objects;
}

async function signInDemo() {
  const password = randomBytes(32).toString("base64url");
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { purpose: marker } });
  if (created.error) {
    assert.equal(created.error.code, "email_exists", "Error al crear el usuario de prueba.");
    for (let page = 1; ; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 100 });
      assert(!error, "Error al buscar el usuario de prueba.");
      const user = data.users.find((item: { email?: string }) => item.email === email);
      if (user) {
        assert.equal(user.app_metadata.purpose, marker, "La cuenta existente pertenece a otro flujo.");
        const updated = await admin.auth.admin.updateUserById(user.id, { password });
        assert(!updated.error, "Error al actualizar la contraseña temporal de la cuenta de prueba.");
        break;
      }
      assert(data.nextPage, "No se encontró la cuenta de prueba.");
    }
  }
  const session = await userClient.auth.signInWithPassword({ email, password });
  assert(session.data.session, "Error al iniciar sesión en Supabase Auth.");
  return session.data.session.access_token as string;
}

await mkdir(join(root, ".tmp"), { recursive: true });
const scratch = await mkdtemp(join(root, ".tmp", "e2e-remote-"));
const workspaceDir = join(scratch, "workspaces");
const configDir = join(scratch, "cli");
const source = await Workspace.open("fuoco-lento", dirname(workspaceSource));
assert.equal(resolve(source.dir), workspaceSource, "El espacio importado debe llamarse fuoco-lento.");
const { business: sourceBusiness, brand, preferences } = await source.bundle();
assert(sourceBusiness.isExample, "El script solo acepta el negocio de demostración.");
const { organizationId: _, ...sourceProfile } = sourceBusiness;
const business = { ...sourceProfile, id: newId("business") };
const ws = await Workspace.create({ business, brand, preferences }, workspaceDir);
const assets = await source.assets();
const originalFirst = assets.find(({ fileName }) => fileName === "IMG_1810.MOV");
const originalSecond = assets.find(({ fileName }) => fileName === "IMG_1811.MOV");
assert(originalFirst && originalSecond, "Importa ambas tomas en el espacio de demostración.");
const first = { ...originalFirst, id: newId("asset"), businessId: business.id };
const second = { ...originalSecond, id: newId("asset"), businessId: business.id };
assert(first?.originalPath && second?.originalPath, "Importa IMG_1810.MOV e IMG_1811.MOV en el espacio de demostración.");
const originalPaths = [first.originalPath, second.originalPath];
const before = await Promise.all(originalPaths.map(async (path) => {
  const { size, mtimeMs } = await stat(path);
  return { size, mtimeMs };
}));
for (const authorized of await source.sources()) await ws.addSource(authorized.path, authorized.label);
await ws.upsertAssets([first, second]);
for (const [original, fixture] of [[originalFirst, first], [originalSecond, second]] as const) {
  const transcript = await source.transcript(original.id);
  assert(transcript?.words.length, "Prepara las transcripciones locales del material de demostración.");
  await writeFile(ws.p("inventory", "transcripts", fixture.id + ".json"), JSON.stringify({ ...transcript, assetId: fixture.id }));
}
const card = preferences.editing.closingCard.assetPath;
if (card) {
  await mkdir(dirname(ws.p(card)), { recursive: true });
  await copyFile(source.p(card), ws.p(card));
}
const campaign = await ws.createCampaign({
  title: "Demostración remota", objective: "Validar el circuito con material real", sourceAssetIds: [first.id, second.id],
});
const content = await ws.createContent({ campaignId: campaign.id, kind: "reel", title: "Impasto e forno", platforms: ["instagram"] });
const plan = EditPlan.parse({
  title: content.title, format: "9:16",
  clips: [
    { assetId: first.id, start: 5.5, end: 13 },
    { assetId: first.id, start: 33, end: 40 },
    { assetId: second.id, start: 0, end: 5 },
  ],
  subtitles: { enabled: true, language: business.languages.content, style: "karaoke", position: "bottom", activeWordColor: "#E53935" },
  closingCard: { enabled: Boolean(card), durationSec: 3 },
  rulesApplied: preferences.rules.filter(({ active }) => active).slice(1, 3).map(({ id }) => id),
});
const { revision } = await ws.createRevision(content.id, { editPlan: plan });

const environment = { ...process.env, PORT: String(port), MOS_API_HOST: "127.0.0.1", MOS_DEV_TOKEN: "" };
const api = spawn(process.execPath, ["--import", "tsx", "apps/api/src/index.ts"], {
  cwd: root, env: environment, windowsHide: true, stdio: ["ignore", "pipe", "ignore"],
});
const exit = once(api, "exit");
const cli = async (...args: string[]) => {
  const childEnv: NodeJS.ProcessEnv = { ...process.env, MOS_CLI_CONFIG_DIR: configDir, MOS_API_URL: apiUrl, MOS_WORKSPACE_ADAPTER: "" };
  for (const name of ["SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_DB_URL", "MINIMAX_API_KEY"]) delete childEnv[name];
  try {
    const result = await exec(process.execPath, [join(root, "apps", "cli", "bin.mjs"), ...args], {
      cwd: root, env: childEnv, timeout: 600_000, windowsHide: true,
    });
    process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
  } catch (error) {
    const failure = error as { stdout?: string; stderr?: string; code?: number };
    if (failure.stdout) process.stdout.write(failure.stdout);
    if (failure.stderr) process.stderr.write(failure.stderr);
    // The spawn exception embeds the command line, including the link code.
    throw new Error("Falló marketing-os " + args[0] + " (" + (failure.code ?? "timeout") + ").");
  }
};

let revoke: (() => Promise<unknown>) | undefined;
let fixtureOrganizationId: string | undefined;
try {
  await Promise.race([
    once(api.stdout!, "data"),
    exit.then(() => { throw new Error("La API no pudo arrancar en el puerto " + port + "."); }),
    delay(15_000, undefined, { ref: false }).then(() => { throw new Error("La API no arrancó a tiempo."); }),
  ]);
  const healthy = await fetch(new URL("/v1/health", apiUrl), { signal: AbortSignal.timeout(10_000) });
  assert(healthy.ok);
  assert.deepEqual(await healthy.json(), { ok: true });
  const call = createApiClient({ baseUrl: apiUrl, token: await signInDemo() });
  const registered = await call("createBusiness", { body: { business, brand, preferences } });
  fixtureOrganizationId = registered.business.organizationId;
  console.log("Negocio registrado", business.id, email);
  const { code } = await call("linkStart", { body: { businessId: business.id } });
  await cli("link", "--name", "Demostración E2E remota", "--code", code);
  const { deviceId } = await readJson(join(configDir, "credentials.json"), LinkCompleteResponse);
  revoke = () => call("revokeDevice", { params: { deviceId } });
  await cli("init", "--business-id", business.id, "--workspace-dir", workspaceDir);
  const syncing = performance.now();
  await cli("sync");
  const syncSeconds = (performance.now() - syncing) / 1000;
  const remoteAssets = await call("listAssets", { params: { businessId: business.id } });
  for (const id of [first.id, second.id]) {
    const remote = remoteAssets.find((asset) => asset.id === id);
    assert(remote && !remote.originalPath && !remote.objectKey && remote.location === "local", "El inventario remoto expuso un original.");
  }
  assert.equal((await ws.asset(first.id)).originalPath, first.originalPath);

  const queued = await call("createJob", { body: {
    businessId: business.id, type: "render_preview", compute: "local", input: { revisionId: revision.id },
    idempotencyKey: "render_preview:" + business.id + ":" + revision.id,
  } });
  assert.equal(queued.status, "queued");
  console.log("Trabajo en cola", queued.jobId);
  const rendering = performance.now();
  let job = await call("getJob", { params: { jobId: queued.jobId } });
  for (let attempt = 0; attempt < 10 && job.status === "queued"; attempt++) {
    await cli("worker", "--once", "--types", "render_preview");
    job = await call("getJob", { params: { jobId: queued.jobId } });
  }
  const workerSeconds = (performance.now() - rendering) / 1000;
  assert.equal(job.status, "completed", job.error?.code + " " + job.error?.message);
  const deliverable = Deliverable.parse(job.result?.deliverable);
  assert(deliverable.objectKey && deliverable.qa?.passed, "El render requiere un objeto remoto y QA aprobada.");
  await cli("sync");
  assert.equal((await ws.job(job.id)).status, "completed");
  const pulled = (await ws.revision(content.id, revision.id)).preview;
  assert.equal(pulled?.objectKey, deliverable.objectKey);
  assert.equal(pulled?.location, "synced");
  assert(pulled.path && (await stat(ws.p(pulled.path))).size === deliverable.sizeBytes);

  const download = async (signed: { location: string; url?: string }) => {
    assert(signed.location === "remote" && signed.url, "La API no devolvió una URL remota.");
    const response = await fetch(signed.url, { redirect: "error", signal: AbortSignal.timeout(90_000) });
    assert(response.ok, "Error HTTP al descargar del almacenamiento privado.");
    return new Uint8Array(await response.arrayBuffer());
  };
  const downloading = performance.now();
  const video = await download(await call("deliverableUrl", { params: { deliverableId: deliverable.id } }));
  const downloadSeconds = (performance.now() - downloading) / 1000;
  assert.equal(video.length, deliverable.sizeBytes);
  assert.equal(sha256(video), deliverable.sha256);
  assert.equal(Buffer.from(video.subarray(4, 8)).toString(), "ftyp", "La descarga no es un MP4.");

  await verifyInventoryUpload(call, business.id, video);

  const poster = await download(await call("revisionImageUrl", { params: { revisionId: revision.id } }));
  assert.equal(Buffer.from(poster.subarray(0, 3)).toString("hex"), "ffd8ff", "La descarga no es un JPEG.");
  const notifications = await call("listNotifications", { query: { businessId: business.id } });
  const notification = notifications.find(({ jobId }) => jobId === job.id);
  assert(notification, "Falta la notificación del render.");
  const stored = await bucket.list(deliverable.objectKey.split("/").slice(0, -1).join("/"));
  assert(!stored.error, "Error al verificar los objetos del render en el bucket.");
  const objects = stored.data.map(({ name }: { name: string }) => name).sort();
  const prefix = job.id + "-" + job.attempts + "-";
  assert.deepEqual(objects, [prefix + "poster.jpg", prefix + "preview.mp4"]);

  const runWorker = async (jobId: string, type: "render_final" | "build_website") => {
    const start = performance.now();
    console.log("Trabajo en cola", type, jobId);
    let job = await call("getJob", { params: { jobId } });
    for (let attempt = 0; attempt < 10 && job.status === "queued"; attempt++) {
      await cli("worker", "--once", "--types", type);
      job = await call("getJob", { params: { jobId } });
    }
    assert.equal(job.status, "completed", job.error?.code + " " + job.error?.message);
    return { job, seconds: (performance.now() - start) / 1000 };
  };
  const chosen = await call("useRevision", { params: { contentId: content.id }, body: { revisionId: revision.id } });
  assert.equal(chosen.content.pendingUseRevisionId, revision.id);
  assert(chosen.job, "La versión elegida debe generar su alta calidad.");
  const finalRun = await runWorker(chosen.job.jobId, "render_final");
  const final = Deliverable.parse(finalRun.job.result?.deliverable);
  assert.equal(final.kind, "final");
  assert(final.path && final.qa?.passed);
  assert.equal((await stat(ws.p(final.path))).size, final.sizeBytes);
  const probe = await exec("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries",
    "stream=width,height", "-of", "csv=p=0", ws.p(final.path)]);
  assert.equal(probe.stdout.trim(), "1080,1920");
  const listedFinal = await call("getContent", { params: { contentId: content.id } });
  assert.equal(listedFinal.content.inUseRevisionId, revision.id);
  assert.equal(listedFinal.content.pendingUseRevisionId, undefined);
  assert.equal(listedFinal.revisions.find(({ id }) => id === revision.id)?.final?.id, final.id);
  const finalUrl = await call("deliverableUrl", { params: { deliverableId: final.id } });
  if (final.sizeBytes <= MAX_UPLOAD_BYTES) {
    assert(final.objectKey);
    const bytes = await download(finalUrl);
    assert.equal(bytes.length, final.sizeBytes);
    assert.equal(sha256(bytes), final.sha256);
  } else {
    assert.equal(final.objectKey, undefined);
    assert.equal(final.location, "local");
    assert.deepEqual(finalUrl, { location: "local" });
  }
  console.log(JSON.stringify({
    type: "render_final", businessId: business.id, jobId: finalRun.job.id, attempts: finalRun.job.attempts,
    status: finalRun.job.status, deliverableId: final.id, width: final.width, height: final.height, bytes: final.sizeBytes,
    location: finalUrl.location, encoder: final.encoder, sha256: final.sha256, qaPassed: final.qa.passed,
    renderSeconds: final.renderSeconds, workerSeconds: finalRun.seconds,
  }, null, 2));
  await cli("sync");

  const websiteQueue = await call("buildWebsite", { params: { businessId: business.id },
    body: { themeVariant: "artisan", locale: "es" } });
  const websiteRun = await runWorker(websiteQueue.jobId, "build_website");
  const latest = await call("latestWebsiteBuild", { params: { businessId: business.id } });
  assert(latest?.result);
  assert.equal(latest.jobId, websiteRun.job.id);
  assert.equal(latest.status, "completed");
  assert(latest.result.pages.includes("/"));
  const index = await readFile(ws.p(latest.result.distDir, "index.html"), "utf8");
  assert(index.includes(business.name));
  const archive = ws.p(latest.result.projectDir, websiteArchive(websiteRun.job.attempts));
  assert.equal((await stat(archive)).size, latest.result.zipSizeBytes);
  const zipUrl = await call("websiteZipUrl", { params: { businessId: business.id, jobId: latest.jobId } });
  assert.equal(zipUrl.location, latest.result.zipLocation);
  if (latest.result.zipSizeBytes <= MAX_UPLOAD_BYTES) {
    const zip = await download(zipUrl);
    assert.equal(zip.length, latest.result.zipSizeBytes);
    assert.equal(Buffer.from(zip.subarray(0, 4)).toString("hex"), "504b0304");
    assert.equal(sha256(zip), sha256(await readFile(archive)));
  } else {
    assert.deepEqual(zipUrl, { location: "local" });
  }
  const listing = process.platform === "win32"
    ? await exec(join(process.env.SystemRoot ?? "C:/Windows", "System32", "tar.exe"), ["-tf", archive])
    : await exec("unzip", ["-Z1", archive]);
  const entries = new Set(listing.stdout.trim().split(/\r?\n/));
  for (const required of [
    "dist/index.html", "src/data/site.json", "public/media/og-image.jpg",
    "package.json", "astro.config.mjs", "pnpm-lock.yaml", "pnpm-workspace.yaml", "README.md",
  ]) assert(entries.has(required), "Falta en el ZIP: " + required);
  console.log(JSON.stringify({
    type: "build_website", businessId: business.id, jobId: latest.jobId, status: latest.status, attempts: websiteRun.job.attempts,
    pages: latest.result.pages, distBytes: latest.result.sizeBytes, zipBytes: latest.result.zipSizeBytes,
    location: zipUrl.location, workerSeconds: websiteRun.seconds, builtAt: latest.result.builtAt,
  }, null, 2));

  const mirrorDir = join(scratch, "mirror");
  await cli("init", "--business-id", business.id, "--workspace-dir", mirrorDir);
  await cli("sync");
  const mirror = await Workspace.open(business.id, mirrorDir);
  const mirrored = (await mirror.revision(content.id, revision.id)).preview;
  assert.equal(mirrored?.location, "remote-only");
  assert.equal(mirrored?.objectKey, deliverable.objectKey);
  assert.equal(mirrored.path, undefined);
  assert.equal((await mirror.asset(first.id)).originalPath, undefined);
  assert.deepEqual(await mirror.sources(), []);

  const after = await Promise.all(originalPaths.map(async (path) => {
    const { size, mtimeMs } = await stat(path);
    return { size, mtimeMs };
  }));
  assert.deepEqual(after, before);
  console.log(JSON.stringify({
    email, businessId: business.id, deviceId, jobId: job.id, status: job.status, attempts: job.attempts,
    revisionId: revision.id, deliverableId: deliverable.id, notificationId: notification.id,
    videoBytes: video.length, posterBytes: poster.length, sha256: deliverable.sha256,
    width: deliverable.width, height: deliverable.height, durationSec: deliverable.durationSec,
    encoder: deliverable.encoder, qaPassed: deliverable.qa.passed, syncSeconds, workerSeconds,
    renderSeconds: deliverable.renderSeconds, downloadSeconds, totalSeconds: (performance.now() - started) / 1000,
  }, null, 2));
} finally {
  try {
    if (revoke) await revoke();
  } finally {
    try {
      if (fixtureOrganizationId) {
        const objects = await fixtureObjects(business.id);
        if (objects.length) {
          const removed = await bucket.remove(objects);
          assert(!removed.error, "No se pudieron retirar los objetos de la prueba.");
        }
        const deleted = await admin.from("organizations").delete().eq("id", fixtureOrganizationId);
        assert(!deleted.error, "No se pudo retirar la organización de prueba.");
      }
    } finally {
      await rm(join(configDir, "credentials.json"), { force: true });
      api.kill();
      await exit;
    }
  }
}
