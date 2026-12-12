import { readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { setTimeout as delay } from "node:timers/promises";
import { CalendarEntry, CampaignInputFields, MediaAnalysis, PanelIntakeCatalog, Report, RevisionMode, RuleAttachmentKind, Sha256, SocialLinks, TranscriptSelection, planBase, type Job } from "@mos/schemas";
import { BusinessStyleId, ReferenceBrief, StyleProfile, StyleReferenceId, StyleSelection, StyleVisualAnalysis } from "@mos/schemas";
import { addStyleReference, applyStyleToContent, deleteStyleReference, getStyleReference, listStyleReferences, recordStyleAnalysis,
  requireContentStyle, resolveContentStyle, saveBusinessStyle, updateStyleProfile } from "@mos/core";
import { referenceView, remoteStyle } from "./style-references.ts";
import { Workspace, WorkspaceError, withLock } from "@mos/workspace";
import {
  WebsiteBuildInput,
  buildPanelSnapshot,
  buildRuleAttachmentsPanelState,
  buildWebsitePanelState,
  businessContextMarkdown,
  getEngine,
  importFiles,
  inspectSourceFolder,
  inventorySummary,
  kickRunner,
  proposeRevision,
  previewSourceFolder,
  queueWebsiteBuild,
  recordAnalysis,
  requestChanges,
  retryLocalJob,
  scanFolder,
  validateLocalSource,
  toPanelTransport,
  uploadVersion,
  useRevision,
  startWebsitePreview,
  websitePreviewDirectory,
} from "@mos/core";

// ---------- environment ----------
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
if (existsSync(join(REPO_ROOT, ".env"))) process.loadEnvFile(join(REPO_ROOT, ".env"));
process.env.MOS_WORKSPACES_DIR ??= join(REPO_ROOT, "workspaces");
process.env.MOS_PANEL_DIR ??= join(REPO_ROOT, "apps", "deska-panel");

type ToolResult = { content: ({ type: "text"; text: string } | { type: "image"; data: string; mimeType: string })[]; structuredContent?: Record<string, unknown>; isError?: boolean };

const ok = (data: unknown, note?: string, compact = false): ToolResult => ({
  content: [{ type: "text", text: (note ? note + "\n" : "") + JSON.stringify(data, null, compact ? undefined : 2) }],
  structuredContent: (typeof data === "object" && data !== null && !Array.isArray(data) ? data : { result: data }) as Record<string, unknown>,
});
const fail = (e: unknown): ToolResult => {
  const err = e as Error & { code?: string; details?: unknown };
  return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: { code: err.code ?? "failed", message: err.message, details: err instanceof WorkspaceError ? err.details : undefined } }, null, 2) }] };
};
const safe =
  <A,>(fn: (args: A) => Promise<ToolResult>) =>
  async (args: A): Promise<ToolResult> => {
    try {
      return await fn(args);
    } catch (e) {
      return fail(e);
    }
  };

async function ws(ref?: string): Promise<Workspace> {
  const r = ref ?? process.env.MOS_DEFAULT_BUSINESS;
  if (r) return Workspace.open(r);
  const all = await Workspace.list();
  if (all.length === 1) return new Workspace(all[0]!.slug);
  if (all.length === 0) throw new WorkspaceError("not_found", "no business yet: run the business-onboarding skill (create_business)");
  throw new WorkspaceError("invalid", `several businesses exist (${all.map((b) => b.slug).join(", ")}): pass "business"`);
}

const jobView = (j: Job) => ({ jobId: j.id, type: j.type, status: j.status, progress: Math.round(j.progress * 100) / 100, label: j.progressLabel, error: j.error, result: j.result, attempts: j.attempts, maxAttempts: j.maxAttempts });
const businessArg = { business: z.string().optional().describe("Business slug or id. Optional when only one business exists.") };
const transcriptArgs = {
  language: TranscriptSelection.shape.language.optional(),
  model: TranscriptSelection.shape.model.unwrap().optional(),
};

function start(w: Workspace) {
  void kickRunner(w).catch((e) => console.error("[runner]", e));
}

const terminal = (job: Job) => ["completed", "failed", "cancelled"].includes(job.status);

async function waitForJobs(w: Workspace, jobIds: string[], seconds: number): Promise<Job[]> {
  const deadline = Date.now() + seconds * 1000;
  for (;;) {
    const jobs = await Promise.all(jobIds.map((id) => w.job(id)));
    const remaining = deadline - Date.now();
    if (jobs.every(terminal) || remaining <= 0) return jobs;
    await delay(Math.min(remaining, 500));
  }
}

/** Register the local Marketing OS tools on a server with no transport attached. */
export function createServer(): McpServer {
  const server = new McpServer({ name: "marketing-os", version: "0.1.0" }, { instructions: "Marketing OS: turn a business's real footage into reviewed reels. Start with list_businesses / get_business. Long operations return a jobId: poll get_job_status or wait_for_jobs. Always respect the active business rules returned by get_business when writing an EditPlan, and list their ids in rulesApplied. After each change, call get_panel_snapshot and pass it to the Deska panel action marketing_os__set_snapshot if the panel is connected." });
  const previews = new Map<string, { distDir: string; handle: Awaited<ReturnType<typeof startWebsitePreview>> }>();
  const pendingPreviews = new Set<Promise<unknown>>();
  server.server.onclose = () => {
    void Promise.allSettled(pendingPreviews).then(async () => {
      const active = [...previews.values()];
      previews.clear();
      await Promise.allSettled(active.map(({ handle }) => handle.close()));
    });
  };

  // ===== Context =====
  server.registerTool("list_businesses", { description: "List the businesses (workspaces) available locally." }, safe(async () => ok({ businesses: (await Workspace.list()).map((b) => ({ id: b.id, slug: b.slug, name: b.name, isExample: b.isExample })) })));

  server.registerTool(
    "get_business",
    { description: "Business profile, brand, editing preferences, ACTIVE RULES (must be respected, including local visual attachment paths), strategy and inventory summary.", inputSchema: businessArg },
    safe(async ({ business }) => {
      const w = await ws(business);
      const bundle = await w.bundle();
      const enrichRule = (r: (typeof bundle.preferences.rules)[number]) => ({
        ...r,
        attachments: (r.attachments ?? []).map((att) => ({
          ...att,
          ...(att.localPath ? { absolutePath: w.p(att.localPath) } : {}),
        })),
      });
      const rules = bundle.preferences.rules.filter((r) => r.active).map(enrichRule);
      const enrichedBundle = {
        ...bundle,
        preferences: {
          ...bundle.preferences,
          rules: bundle.preferences.rules.map(enrichRule),
        },
      };
      const styleReferences = (await listStyleReferences(w)).map(({ id, status, profile }) => ({ id, status, name: profile?.name }));
      return ok({ ...enrichedBundle, styleReferences, workspaceDir: w.dir, activeRules: rules, strategy: await w.strategy(), inventory: await inventorySummary(w), contextMarkdown: businessContextMarkdown(bundle.business, bundle.preferences.rules.filter((r) => r.active)) });
    }),
  );

  server.registerTool(
    "create_business",
    {
      description: "Create a business workspace from the onboarding interview (skill business-onboarding). Unknown answers go to `pending` — never invent facts.",
      inputSchema: {
        business: z.record(z.string(), z.unknown()).describe("Business fields: slug, name, isExample, sector, offering, audience, location, languages{ui,content}, goals[], channels[], contact{}, socialLinks{instagram,tiktok,youtube,facebook,x,linkedin,googleBusiness,website}, pending[]"),
        brand: z.record(z.string(), z.unknown()).optional().describe("Brand: tone, colors[], fonts{}, logoPath, protagonists[{name, role, mustAppear}]"),
        preferences: z.record(z.string(), z.unknown()).optional().describe("Preferences: editing{...}, photo{...}"),
        rules: z.array(z.object({ text: z.string(), scope: z.enum(["video", "photo", "copy", "web", "all"]).default("all") })).optional().describe("Initial rules stated by the owner during onboarding"),
        strategy: z.string().optional().describe("strategy.md content (Spanish)"),
      },
    },
    safe(async ({ business, brand, preferences, rules, strategy }) => {
      const w = await Workspace.create({ business: business as never, brand: brand as never, preferences: preferences as never, strategy });
      for (const r of rules ?? []) await w.addRule({ text: r.text, scope: r.scope, source: { kind: "onboarding" } });
      return ok(await w.bundle(), `Workspace created at ${w.dir}`);
    }),
  );

  server.registerTool(
    "update_business",
    {
      description: "Patch business profile / socialLinks / brand / editing preferences (deep fields replaced as given).",
      inputSchema: {
        ...businessArg,
        business_patch: z.record(z.string(), z.unknown()).optional(),
        social_links: SocialLinks.optional().describe("Optional validated & normalized social profile links (instagram, tiktok, youtube, facebook, x, linkedin, googleBusiness, website). Accepts URLs or @handles."),
        brand_patch: z.record(z.string(), z.unknown()).optional(),
        editing_patch: z.record(z.string(), z.unknown()).optional(),
        strategy: z.string().optional(),
      },
    },
    safe(async ({ business, business_patch, social_links, brand_patch, editing_patch, strategy }) => {
      const w = await ws(business);
      if (business_patch || social_links) {
        await w.updateBusiness((b) => {
          const patchLinks =
            business_patch && typeof business_patch.socialLinks === "object" && business_patch.socialLinks !== null
              ? (business_patch.socialLinks as Record<string, unknown>)
              : undefined;
          const mergedLinks = social_links || patchLinks
            ? SocialLinks.parse({ ...b.socialLinks, ...(patchLinks ?? {}), ...(social_links ?? {}) })
            : b.socialLinks;
          return {
            ...b,
            ...(business_patch ?? {}),
            socialLinks: mergedLinks,
            id: b.id,
            slug: b.slug,
          } as typeof b;
        });
      }
      if (brand_patch) await w.updateBrand((b) => ({ ...b, ...brand_patch, businessId: b.businessId }) as typeof b);
      if (editing_patch) await w.updatePreferences((p) => ({ ...p, editing: { ...p.editing, ...editing_patch } as typeof p.editing }));
      if (strategy) await w.writeStrategy(strategy);
      return ok(await w.bundle());
    }),
  );

  server.registerTool(
    "add_rule",
    {
      description: "Add a persistent business rule (manual or onboarding), optionally attaching local reference images ('do', 'dont', 'reference') copied into workspaces/<slug>/rules/attachments/. Corrections on a revision should use request_changes instead, which links the rule to that revision.",
      inputSchema: {
        ...businessArg,
        text: z.string().min(3),
        scope: z.enum(["video", "photo", "copy", "web", "all"]).default("all"),
        source: z.enum(["manual", "onboarding"]).default("manual"),
        attachments: z
          .array(
            z.object({
              sourcePath: z.string().min(1).describe("Absolute or relative local path to a JPG/PNG/WebP/HEIC image (max 10 MB); original is copied, never modified."),
              kind: RuleAttachmentKind.default("reference"),
              caption: z.string().max(300).optional(),
            })
          )
          .max(20)
          .optional(),
      },
    },
    safe(async ({ business, text, scope, source, attachments }) => {
      const w = await ws(business);
      const copied = [];
      for (const att of attachments ?? []) {
        copied.push(await w.copyRuleAttachment(att));
      }
      const created = await w.addRule({ text, scope, source: { kind: source }, attachments: copied });
      return ok({
        ...created,
        attachments: created.attachments.map((att) => ({
          ...att,
          ...(att.localPath ? { absolutePath: w.p(att.localPath) } : {}),
        })),
      });
    }),
  );

  server.registerTool(
    "set_rule_active",
    { description: "Enable or disable a business rule.", inputSchema: { ...businessArg, ruleId: z.string(), active: z.boolean() } },
    safe(async ({ business, ruleId, active }) => ok(await (await ws(business)).setRuleActive(ruleId, active))),
  );

  // ===== Media =====
  server.registerTool(
    "preview_source_folder",
    { description: "Lee nombres, tamaños y duraciones de una carpeta multimedia local sin registrarla. Devuelve una huella para confirmar la importación.", inputSchema: {
      ...businessArg, path: z.string(), recursive: z.boolean().default(false), limit: z.number().int().min(1).max(500).default(20),
    } },
    safe(async ({ business, path, recursive, limit }) => {
      await ws(business);
      const scan = await inspectSourceFolder(path, recursive);
      return ok({ ...(await previewSourceFolder({ ...scan, entries: scan.entries.slice(0, limit) })), total: scan.entries.length });
    }),
  );
  server.registerTool(
    "add_source_folder",
    { description: "Authorize a local folder as a READ-ONLY media source for this business (originals are never modified or copied).", inputSchema: { ...businessArg, path: z.string(), label: z.string().optional() } },
    safe(async ({ business, path, label }) => {
      const w = await ws(business);
      const src = await w.addSource(await validateLocalSource(path), label);
      const files = await scanFolder(src.path, { validatePath: true });
      return ok({ source: src, mediaFilesFound: files.length, sample: files.slice(0, 10).map((f) => f.split(/[\\/]/).pop()) });
    }),
  );

  server.registerTool(
    "import_media",
    { description: "Register media from an authorized absolute local folder. Returns a jobId. Use `files` (names) to import a subset.", inputSchema: { ...businessArg, folder: z.string().optional(), path: z.string().optional(), manifest: Sha256.optional(), files: z.array(z.string()).optional().describe("File names to include; default all"), recursive: z.boolean().default(false) } },
    safe(async ({ business, folder, path, manifest, files, recursive }) => {
      const w = await ws(business);
      if ((!folder && !path) || (folder && path && folder !== path)) throw new WorkspaceError("invalid", "Indica una única ruta.");
      const source = await validateLocalSource(path ?? folder!);
      if (!(await w.isAuthorizedSourcePath(source))) throw new WorkspaceError("invalid", "Autoriza la ruta con add_source_folder.");
      const scan = manifest ? await inspectSourceFolder(source, recursive) : undefined;
      if (scan && scan.manifest !== manifest) throw new WorkspaceError("invalid", "La carpeta cambió. Solicita otra vista previa.");
      const list = scan && !files ? scan.entries.map(({ file }) => file) :
        await scanFolder(source, { recursive, include: files, validatePath: true });
      const sourceStats = await Promise.all(list.map(async (path) => {
        if (!(await w.isAuthorizedSourcePath(path))) return null;
        const info = await stat(path).catch(() => undefined);
        return info ? [info.size, info.mtimeMs, info.ctimeMs] : null;
      }));
      const { job } = await w.createJob({ type: "import", input: { files: list, sourceStats, validatePath: true } });
      start(w);
      return ok({ ...jobView(job), files: list.length });
    }),
  );

  server.registerTool(
    "list_media",
    { description: "List inventory assets with technical facts, derived files and analysis. Set limit to request a partial list.", inputSchema: { ...businessArg, kind: z.enum(["video", "photo", "live-photo-motion", "audio", "other"]).optional(), analyzed: z.boolean().optional(), minDurationSec: z.number().optional(), limit: z.number().int().min(1).max(500).optional() } },
    safe(async ({ business, kind, analyzed, minDurationSec, limit }) => {
      const w = await ws(business);
      const assets = (await w.assets())
        .filter((a) => (!kind || a.kind === kind) && (analyzed === undefined || !!a.analysis === analyzed) && (!minDurationSec || (a.probe.durationSec ?? 0) >= minDurationSec));
      const list = (limit === undefined ? assets : assets.slice(0, limit))
        .map((a) => ({ id: a.id, file: a.fileName, kind: a.kind, durationSec: a.probe.durationSec, size: `${a.probe.width}x${a.probe.height}`, fps: a.probe.fps, hdr: a.probe.hdr, hasAudio: a.probe.hasAudio, capturedAt: a.probe.capturedAt, derived: a.derived, analysis: a.analysis ? { description: a.analysis.description, tags: a.analysis.tags, quality: a.analysis.quality, moments: a.analysis.moments } : undefined }));
      return ok({ count: list.length, assets: list, summary: await inventorySummary(w) });
    }),
  );

  server.registerTool(
    "prepare_media",
    { description: "Prepara proxies, hojas, fotos o transcripciones. Cada transcripción se guarda por recurso, idioma y modelo.", inputSchema: { ...businessArg, assetIds: z.array(z.string()).min(1).max(200), steps: z.array(z.enum(["proxy", "contact_sheet", "transcribe", "photo_enhance"])).default(["contact_sheet"]), ...transcriptArgs } },
    safe(async ({ business, assetIds, steps, language, model }) => {
      const w = await ws(business);
      const selection = steps.includes("transcribe") ? await w.transcriptSelection({ language, model }) : undefined;
      const jobs = [];
      for (const assetId of new Set(assetIds)) {
        const a = await w.asset(assetId);
        for (const step of new Set(steps)) {
          if (step === "transcribe" && !a.probe.hasAudio) continue;
          if (step === "photo_enhance" && a.kind !== "photo") continue;
          if ((step === "proxy" || step === "contact_sheet") && !["video", "live-photo-motion"].includes(a.kind)) continue;
          jobs.push(jobView((await w.createJob({ type: step, input: { assetId: a.id, ...(step === "transcribe" ? selection : {}) } })).job));
        }
      }
      start(w);
      return ok({ queued: jobs.length, jobs });
    }),
  );

  server.registerTool(
    "get_contact_sheet",
    { description: "Return the contact sheet image of a video (timestamped frames) so YOU can see and classify it, then call record_media_analysis.", inputSchema: { ...businessArg, assetId: z.string() } },
    safe(async ({ business, assetId }) => {
      const w = await ws(business);
      const a = await w.asset(assetId);
      if (!a.derived.contactSheetPath) throw new WorkspaceError("not_found", `no contact sheet yet for ${a.fileName}: prepare_media with steps ["contact_sheet"]`);
      const data = (await readFile(join(w.dir, a.derived.contactSheetPath))).toString("base64");
      const t = await w.transcript(a.id);
      return { content: [{ type: "text", text: `${a.fileName} · ${a.probe.durationSec?.toFixed(1)} s · ${a.probe.width}x${a.probe.height}${t ? `\nTranscript (${t.language}): ${t.segments.map((s) => `[${s.start.toFixed(1)}] ${s.text}`).join(" ").slice(0, 3000)}` : ""}` }, { type: "image", data, mimeType: "image/jpeg" }] };
    }),
  );

  server.registerTool(
    "record_media_analysis",
    { description: "Store your semantic analysis of an asset (what is visible, tags, people, quality, notable moments in seconds, suggested uses).", inputSchema: { ...businessArg, assetId: z.string(), analysis: MediaAnalysis.omit({ at: true, by: true }) } },
    safe(async ({ business, assetId, analysis }) => ok(await recordAnalysis(await ws(business), assetId, analysis))),
  );

  server.registerTool(
    "get_transcript",
    { description: "Lee la transcripción del idioma y modelo solicitados. Los tiempos se expresan en segundos.", inputSchema: { ...businessArg, assetId: z.string(), words: z.boolean().default(false), ...transcriptArgs } },
    safe(async ({ business, assetId, words, language, model }) => {
      const w = await ws(business);
      const asset = await w.asset(assetId);
      const selection = await w.transcriptSelection({ language, model });
      const t = await w.transcript(asset.id, selection);
      if (!t) throw new WorkspaceError("not_found", `Falta la transcripción (${selection.language}, ${selection.model}). Usa prepare_media.`);
      return ok(words ? t : { ...t, words: undefined, wordCount: t.words.length });
    }),
  );

  const localReference = async (w: Workspace, referenceId: string) => getStyleReference(w, referenceId).catch((error) => {
    if (!(error instanceof WorkspaceError) || error.code !== "not_found") throw error;
  });
  const missingStyle = () => new WorkspaceError("not_found", "No se encontró la referencia o el estilo del negocio.");

  server.registerTool("add_style_reference", {
    description: "Añade un vídeo de referencia desde una ruta autorizada o un enlace público. Devuelve jobId para wait_for_jobs.",
    inputSchema: { ...businessArg, filePath: z.string().optional(), url: z.url().optional(), userBrief: ReferenceBrief, transcriptModel: transcriptArgs.model },
  }, safe(async ({ business, ...input }) => {
    const w = await ws(business);
    const { reference, job } = await addStyleReference(w, input);
    start(w);
    return ok({ referenceId: reference.id, ...jobView(job) });
  }));

  server.registerTool("get_style_reference", {
    description: "Consulta las métricas, los planos y las rutas locales. Abre e inspecciona todos los fotogramas y la hoja de contacto.",
    inputSchema: { ...businessArg, referenceId: StyleReferenceId },
  }, safe(async ({ business, referenceId }) => {
    const w = await ws(business);
    const reference = await localReference(w, referenceId) ?? await remoteStyle(w, "getStyleReference", { referenceId });
    if (!reference) throw missingStyle();
    return ok(await referenceView(w, reference), undefined, true);
  }));

  server.registerTool("record_style_analysis", {
    description: "Registra el análisis visual de la referencia después de inspeccionar todos los fotogramas y su hoja. Deriva un perfil editable.",
    inputSchema: { ...businessArg, referenceId: StyleReferenceId, visual: StyleVisualAnalysis,
      name: z.string().trim().min(1).max(120).optional(), expectedVersion: z.number().int().positive().optional() },
  }, safe(async ({ business, referenceId, visual, name, expectedVersion }) => {
    const w = await ws(business);
    const local = await localReference(w, referenceId);
    const reference = local ?? await remoteStyle(w, "getStyleReference", { referenceId });
    if (!reference) throw missingStyle();
    if (!(await referenceView(w, reference)).visualFilesAvailable) {
      throw new WorkspaceError("invalid", "Inspecciona todos los fotogramas y la hoja en el equipo que realizó el análisis.");
    }
    const version = expectedVersion ?? reference.version;
    const recorded = local ? await recordStyleAnalysis(w, referenceId, visual, name, version)
      : await remoteStyle(w, "recordStyleAnalysis", { referenceId }, { visual, name, expectedVersion: version });
    if (!recorded) throw missingStyle();
    return ok({ referenceId, status: recorded.status, version: recorded.version, visual: recorded.visual, profile: recorded.profile });
  }));

  server.registerTool("update_style_profile", {
    description: "Actualiza el perfil editable de una referencia o de un estilo guardado.",
    inputSchema: { ...businessArg, ...StyleSelection.shape, profile: StyleProfile, expectedVersion: z.number().int().positive() },
  }, safe(async ({ business, styleReferenceId, styleId, profile, expectedVersion }) => {
    const w = await ws(business);
    if (Boolean(styleReferenceId) === Boolean(styleId)) throw new WorkspaceError("invalid", "Elige un estilo o una referencia.");
    if (styleReferenceId) {
      if (await localReference(w, styleReferenceId)) return ok(await updateStyleProfile(w, styleReferenceId, profile, expectedVersion));
      const reference = await remoteStyle(w, "updateStyleReference", { referenceId: styleReferenceId }, { profile, expectedVersion });
      if (!reference) throw missingStyle();
      return ok(reference);
    }
    const local = (await w.preferences()).styles?.find((item) => item.id === styleId);
    if (local) {
      const updated = await w.updatePreferences((prefs) => {
        const current = prefs.styles?.find((item) => item.id === styleId);
        if (!current) throw missingStyle();
        if (current.version !== expectedVersion) throw new WorkspaceError("version_conflict", "El estilo cambió.", current);
        return { ...prefs, styles: prefs.styles?.map((item) => item.id === styleId
          ? { ...item, profile, name: profile.name, updatedAt: new Date().toISOString(), version: item.version + 1 } : item) };
      });
      return ok(updated.styles?.find((item) => item.id === styleId));
    }
    const style = await remoteStyle(w, "updateBusinessStyle", { styleId: BusinessStyleId.parse(styleId) }, { profile, expectedVersion });
    if (!style) throw missingStyle();
    return ok(style);
  }));

  server.registerTool("save_business_style", {
    description: "Guarda para el negocio un perfil reutilizable a partir de una referencia lista o de un perfil.",
    inputSchema: { ...businessArg, name: z.string().trim().min(1).max(120), referenceId: StyleReferenceId.optional(), profile: StyleProfile.optional() },
  }, safe(async ({ business, name, referenceId, profile }) => {
    const w = await ws(business);
    if (!referenceId || await localReference(w, referenceId)) return ok(await saveBusinessStyle(w, name, referenceId, profile));
    const style = await remoteStyle(w, "saveBusinessStyle", {}, { name, referenceId, profile });
    if (!style) throw missingStyle();
    return ok(style);
  }));

  server.registerTool("list_styles", {
    description: "Enumera los estilos guardados y las referencias de este negocio.",
    inputSchema: businessArg,
  }, safe(async ({ business }) => {
    const w = await ws(business);
    const [prefs, local, remote, styles] = await Promise.all([w.preferences(), listStyleReferences(w),
      remoteStyle(w, "listStyleReferences"), remoteStyle(w, "listBusinessStyles")]);
    const summaries = new Map([...(remote ?? []), ...local].map(({ id, status, profile, userBrief, version }) =>
      [id, { id, status, name: profile?.name, userBrief, version }]));
    const allStyles = new Map([...(styles ?? []), ...(prefs.styles ?? [])].map((item) => [item.id, item]));
    return ok({ styles: [...allStyles.values()], references: [...summaries.values()] }, undefined, true);
  }));

  server.registerTool("apply_style_to_content", {
    description: "Asocia un estilo guardado o una referencia lista a una pieza. Sin identificadores retira el estilo.",
    inputSchema: { ...businessArg, contentId: z.string(), ...StyleSelection.shape },
  }, safe(async ({ business, contentId, ...style }) => {
    const w = await ws(business);
    const selection = StyleSelection.parse(style);
    const local = await w.content(contentId).catch((error) => {
      if (!(error instanceof WorkspaceError) || error.code !== "not_found") throw error;
    });
    if (local && ((!selection.styleId && !selection.styleReferenceId) || await resolveContentStyle(w, selection))) {
      return ok(await applyStyleToContent(w, contentId, selection));
    }
    const content = await remoteStyle(w, "attachStyleToContent", { contentId }, selection);
    if (!content) throw missingStyle();
    return ok(content);
  }));

  server.registerTool("delete_style_reference", {
    description: "Elimina el vídeo privado y los derivados de una referencia.",
    inputSchema: { ...businessArg, referenceId: StyleReferenceId },
  }, safe(async ({ business, referenceId }) => {
    const w = await ws(business);
    if (await localReference(w, referenceId)) return ok(await deleteStyleReference(w, referenceId));
    const result = await remoteStyle(w, "deleteStyleReference", { referenceId });
    if (!result) throw missingStyle();
    return ok(result);
  }));

  // ===== Production =====
  server.registerTool(
    "create_campaign",
    { description: "Create a campaign (a batch of contents with one objective).", inputSchema: { ...businessArg, ...CampaignInputFields, sourceAssetIds: z.array(z.string()).optional() } },
    safe(async ({ business, ...input }) => ok(await (await ws(business)).createCampaign(input))),
  );

  server.registerTool(
    "create_content",
    { description: "Create a content item (reel/photo/carousel…) in a campaign, with concept and copy.", inputSchema: { ...businessArg, ...StyleSelection.shape, campaignId: z.string(), kind: z.enum(["reel", "photo", "carousel", "story", "post"]), title: z.string(), concept: z.string().optional(), platforms: z.array(z.enum(["instagram", "facebook", "tiktok", "youtube", "website", "google_business"])).optional(), caption: z.string().optional(), hashtags: z.array(z.string()).optional() } },
    safe(async ({ business, caption, hashtags, ...input }) => {
      const w = await ws(business);
      const selection = await requireContentStyle(w, input);
      return ok(await w.createContent({ ...input, ...selection, copy: { caption: caption ?? "", hashtags: hashtags ?? [] } }));
    }),
  );

  server.registerTool(
    "render_preview",
    { description: "Genera la preview, el storyboard y el QA de un plan. Con mode \"new\" (por defecto) crea otra versión. Con mode \"replace\" rehace la actual, que conserva su plan y su preview hasta que el render termina bien. Una versión en uso o pendiente de uso no se rehace (error version_in_use): crea otra. Una versión subida tampoco (uploaded_version). Si la versión actual es un vídeo subido, parte del plan de la última versión generada (planBaseRevisionId en get_content); sin ninguna generada solo cabe subir otro vídeo (no_generated_version). Incluye las reglas activas en rulesApplied.", inputSchema: { ...businessArg, contentId: z.string(), plan: z.record(z.string(), z.unknown()), mode: RevisionMode.default("new"), transcriptModel: transcriptArgs.model } },
    safe(async ({ business, contentId, plan, mode, transcriptModel }) => {
      const w = await ws(business);
      const { revision, job } = await proposeRevision(w, contentId, plan, { mode, transcriptModel });
      start(w);
      return ok({ revision: { id: revision.id, number: revision.number }, ...jobView(job) });
    }),
  );

  server.registerTool(
    "get_content",
    { description: "A content with all its versions (plan, preview, HQ file, QA, feedback, learned rules; origin \"upload\" marks an uploaded video, without plan). inUseRevisionId is the version in use; pendingUseRevisionId was chosen and waits for its HQ render. planBaseRevisionId is the version whose plan another version starts from.", inputSchema: { ...businessArg, contentId: z.string() } },
    safe(async ({ business, contentId }) => {
      const w = await ws(business);
      const revisions = (await w.revisions(contentId)).map(({ renderInputs, ...revision }) => ({
        ...revision,
        renderInputs: renderInputs && {
          ...renderInputs,
          assets: renderInputs.assets.map(({ transcript, ...asset }) => ({
            ...asset, transcript: transcript && { language: transcript.language, model: transcript.model, createdAt: transcript.createdAt },
          })),
        },
      }));
      const content = await w.content(contentId);
      const base = planBase(revisions, content.currentRevisionId);
      return ok({ content, revisions, style: await resolveContentStyle(w, content), planBaseRevisionId: base.base?.id, planBaseBlocker: base.blocker });
    }),
  );

  server.registerTool(
    "upload_version",
    { description: "Sube un vídeo terminado como la siguiente versión de un contenido (origin \"upload\"). La ruta debe estar dentro de una carpeta autorizada con add_source_folder; el original no se toca: se copia al espacio de trabajo. Rechaza al momento (upload_rejected) un vídeo horizontal, sin pista de vídeo, dañado, menor de 720×1280 o de más de 500 MB. Devuelve el jobId que lo comprueba entero, lo convierte a H.264 SDR solo si es HEVC o HDR y crea su vista previa de 720p; la versión aparece cuando termina, con sus avisos. No pasa a estar en uso sola: use_revision la pone en uso al momento. Una versión subida no se rehace.", inputSchema: { ...businessArg, contentId: z.string(), path: z.string().describe("Ruta absoluta del MP4 en este equipo") } },
    safe(async ({ business, contentId, path }) => {
      const w = await ws(business);
      const { job, warnings } = await uploadVersion(w, contentId, path);
      start(w);
      return ok({ ...jobView(job), warnings });
    }),
  );

  server.registerTool(
    "list_contents",
    { description: "List contents with status, current version, version in use and version pending use.", inputSchema: { ...businessArg, campaignId: z.string().optional() } },
    safe(async ({ business, campaignId }) => {
      const w = await ws(business);
      return ok({ campaigns: await w.campaigns(), contents: (await w.contents(campaignId)).map((c) => ({ id: c.id, campaignId: c.campaignId, title: c.title, kind: c.kind, status: c.status, currentRevisionId: c.currentRevisionId, inUseRevisionId: c.inUseRevisionId, pendingUseRevisionId: c.pendingUseRevisionId })) });
    }),
  );

  server.registerTool(
    "request_changes",
    { description: "Record the owner's correction on the current version, also when it is in use. The content does not change. By default the correction becomes a PERSISTENT BUSINESS RULE (learnRule) so future edits respect it. Then build the next plan with render_preview: another version, or the current one with mode \"replace\".", inputSchema: { ...businessArg, contentId: z.string(), revisionId: z.string(), feedback: z.string().min(1), learnRule: z.boolean().default(true), ruleText: z.string().optional().describe("Generalized rule wording, e.g. 'El pizzaiolo debe aparecer hablando en los 3 primeros segundos'"), ruleScope: z.enum(["video", "photo", "copy", "web", "all"]).default("video") } },
    safe(async ({ business, ...input }) => ok(await requestChanges(await ws(business), input))),
  );

  server.registerTool(
    "use_revision",
    { description: "Put a version in use, only when the owner chooses it. Any version with a verified preview works, not only the current one. With its HQ file ready it is in use at once. Without it, returns the job that renders it from the ORIGINAL files: the version waits in pendingUseRevisionId and replaces the one in use when the job succeeds. If that job fails, call this tool again.", inputSchema: { ...businessArg, contentId: z.string(), revisionId: z.string() } },
    safe(async ({ business, contentId, revisionId }) => {
      const w = await ws(business);
      const { content, job } = await useRevision(w, contentId, revisionId);
      if (job) start(w);
      return ok({ content, job: job && jobView(job) });
    }),
  );

  // ===== Website Studio =====
  server.registerTool(
    "generate_website",
    {
      description: "Genera el sitio estático del negocio en la cola local. Devuelve jobId y estado. Con waitSeconds, incluye páginas, tamaño, avisos y ruta local si termina dentro de ese tiempo.",
      inputSchema: { ...businessArg, ...WebsiteBuildInput.shape, waitSeconds: z.number().int().min(0).max(50).default(0) },
    },
    safe(async ({ business, waitSeconds, ...options }) => {
      const w = await ws(business);
      const job = await queueWebsiteBuild(w, options);
      start(w);
      const result = waitSeconds ? (await waitForJobs(w, [job.id], waitSeconds))[0]! : job;
      return ok({ ...jobView(result), ...result.result });
    }),
  );

  server.registerTool(
    "preview_website",
    {
      description: "Abre la última compilación estática del negocio en un servidor local. Reutiliza una vista previa activa cuando coincide el puerto.",
      inputSchema: { ...businessArg, port: z.number().int().min(0).max(65535).optional() },
    },
    safe(async ({ business, port }) => {
      const w = await ws(business);
      const opening = withLock(`website-preview:${w.dir}`, async () => {
        const distDir = await websitePreviewDirectory(w);
        const current = previews.get(w.dir);
        if (current && current.distDir === distDir && (!port || port === current.handle.port)) {
          return ok({ url: current.handle.url, port: current.handle.port, distDir });
        }
        // Release the old listener first only when the replacement needs its port.
        if (current && port === current.handle.port) {
          await current.handle.close();
          previews.delete(w.dir);
        }
        const handle = await startWebsitePreview(distDir, port ?? 0);
        if (previews.has(w.dir)) await current!.handle.close();
        previews.set(w.dir, { distDir, handle });
        return ok({ url: handle.url, port: handle.port, distDir });
      });
      pendingPreviews.add(opening);
      try {
        return await opening;
      } finally {
        pendingPreviews.delete(opening);
      }
    }),
  );

  // ===== Organization =====
  server.registerTool(
    "get_job_status",
    { description: "Status, progress, and result of jobs. Omitting jobIds returns every job for the business.", inputSchema: { ...businessArg, jobIds: z.array(z.string()).optional().describe("Omit to list every job for the business") } },
    safe(async ({ business, jobIds }) => {
      const w = await ws(business);
      start(w);
      const jobs = jobIds?.length ? await Promise.all(jobIds.map((id) => w.job(id))) : await w.jobs();
      return ok({ jobs: jobs.map(jobView) });
    }),
  );

  server.registerTool(
    "wait_for_jobs",
    { description: "Wait up to `seconds` (max 50) until the given jobs finish; returns their status. Call again if still running.", inputSchema: { ...businessArg, jobIds: z.array(z.string()).min(1), seconds: z.number().int().min(1).max(50).default(40) } },
    safe(async ({ business, jobIds, seconds }) => {
      const w = await ws(business);
      start(w);
      const jobs = await waitForJobs(w, jobIds, seconds);
      return ok({ done: jobs.every(terminal), jobs: jobs.map(jobView) });
    }),
  );

  server.registerTool("retry_job", {
    description: "Reintenta una tarea local fallida y recuperable usando el mismo ID.",
    inputSchema: { ...businessArg, jobId: z.string() },
  }, safe(async ({ business, jobId }) => {
    const w = await ws(business);
    const job = await retryLocalJob(w, jobId);
    start(w);
    return ok(jobView(job));
  }));

  server.registerTool("get_calendar", {
    description: "Lee las entradas y la versión actual del calendario local.", inputSchema: businessArg,
  }, safe(async ({ business }) => ok(await (await ws(business)).calendar())));

  server.registerTool(
    "set_calendar",
    { description: "Actualiza el calendario con la versión leída. Una entrada confirmed requiere que el contenido tenga una versión en uso.", inputSchema: { ...businessArg, entries: z.array(CalendarEntry), expectedVersion: z.number().int().positive() } },
    safe(async ({ business, entries, expectedVersion }) => ok(await (await ws(business)).setCalendar(entries, expectedVersion))),
  );

  server.registerTool(
    "write_report",
    { description: "Guarda un informe nuevo con ID propio. Atribuye cada métrica a su fuente y fecha.", inputSchema: {
      ...businessArg, name: z.string(), markdown: z.string(), kind: Report.shape.kind.optional(),
      periodStart: Report.shape.periodStart, periodEnd: Report.shape.periodEnd,
      metrics: Report.shape.metrics.unwrap().optional(), recommendations: Report.shape.recommendations.unwrap().optional(),
    } },
    safe(async ({ business, name, markdown, ...details }) => {
      const report = await (await ws(business)).writeReport(name, markdown, details);
      return ok({ ...report, path: report.markdownPath });
    }),
  );

  server.registerTool("list_reports", {
    description: "Lista el historial de informes con su ID y ruta.", inputSchema: businessArg,
  }, safe(async ({ business }) => ok({ reports: await (await ws(business)).reports() })));

  server.registerTool("check_hardware", { description: "Detect FFmpeg encoders (verified by a real test encode) and CUDA transcription availability." }, safe(async () => ok(await (await getEngine()).detectHardware())));

  // ===== Deska panel =====
  server.registerTool(
    "get_panel_snapshot",
    { description: "Build the Deska panel state and copy local media. Send setSnapshot to marketing_os__set_snapshot, each upsertContents item to marketing_os__upsert_content, setRules (when present) to marketing_os__set_rules, and setWebsite (when present) to marketing_os__set_website.", inputSchema: { ...businessArg, focusContentId: z.string().optional() } },
    safe(async ({ business, focusContentId }) => {
      const w = await ws(business);
      const snapshot = await buildPanelSnapshot(w, { focusContentId });
      const [setWebsite, setRules, assets, campaigns] = await Promise.all([
        buildWebsitePanelState(w), buildRuleAttachmentsPanelState(w), w.assets(), w.campaigns(),
      ]);
      const setIntakeCatalog = PanelIntakeCatalog.parse({
        businessId: snapshot.business.id,
        campaigns: campaigns.slice(-30).reverse().map(({ id, title }) => ({ id, name: title.slice(0, 255) })),
        assets: assets.slice(-100).reverse().map(({ id, fileName }) => ({ id, name: fileName.slice(0, 255) })),
      });
      return ok({ ...toPanelTransport(snapshot, setWebsite, setRules), setIntakeCatalog, styleSummary: snapshot.styleSummary }, undefined, true);
    }),
  );

  return server;
}
