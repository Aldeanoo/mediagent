import { mkdir, readdir, rm } from "node:fs/promises";
import {
  AnalyzeReferenceInput, BusinessStyle, BusinessStyleId, ReferenceBrief, StyleProfile, StyleReference,
  StyleReferenceId, StyleSelection, StyleVisualAnalysis, deriveStyleProfile, newId, publicReferenceLink,
  referenceRenderStyle, type ContentItem, type Job, type Preferences, type ProgressFn, type RenderStyle,
} from "@mos/schemas";
import { ReferenceError, analyzeReference, stageReferenceFile } from "@mos/media-engine";
import { WorkspaceError, exists, nowIso, readJson, withDiskLock, writeJson, type Workspace } from "@mos/workspace";
import { validateLocalSource } from "./local-source.ts";

const recordPath = (ws: Workspace, id: string) => ws.p("references", StyleReferenceId.parse(id), "reference.json");
const isMissing = (error: unknown) => error instanceof WorkspaceError && error.code === "not_found";
const missing = () => new WorkspaceError("not_found", "No se encontró la referencia o el estilo del negocio.");

async function withReferences<T>(ws: Workspace, operation: () => Promise<T>) {
  await mkdir(ws.p("references"), { recursive: true });
  return withDiskLock(ws.p(".references.sqlite"), operation);
}

export async function getStyleReference(ws: Workspace, referenceId: string) {
  const record = await readJson(recordPath(ws, referenceId), StyleReference);
  if (record.id !== referenceId || record.businessId !== (await ws.business()).id) throw missing();
  return record;
}

export async function listStyleReferences(ws: Workspace) {
  const dirs = await readdir(ws.p("references"), { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const result = await Promise.all(dirs.filter((entry) => entry.isDirectory() && StyleReferenceId.safeParse(entry.name).success)
    .map(({ name }) => getStyleReference(ws, name).catch((error) => { if (!isMissing(error)) throw error; })));
  return result.flatMap((item) => item ?? []);
}

async function changeStyleReference(ws: Workspace, id: string, mutate: (reference: StyleReference) => StyleReference, expected?: number) {
  const current = await getStyleReference(ws, id);
  if (expected !== undefined && expected !== current.version) {
    throw new WorkspaceError("version_conflict", "La referencia cambió. Vuelve a cargarla.", {
      referenceId: current.id, version: current.version, status: current.status,
    });
  }
  const next = StyleReference.parse({ ...mutate(current), updatedAt: nowIso(), version: current.version + 1 });
  await writeJson(recordPath(ws, id), next);
  return next;
}

export async function addStyleReference(ws: Workspace, input: { filePath?: string; url?: string; userBrief: string; transcriptModel?: string }) {
  const userBrief = ReferenceBrief.parse(input.userBrief);
  if (Boolean(input.filePath) === Boolean(input.url)) throw new WorkspaceError("invalid", "Elige un archivo o un enlace.");
  const referenceId = newId("styleReference");
  const link = input.url ? publicReferenceLink(input.url) : undefined;
  if (input.url && !link) throw new WorkspaceError("invalid", "Introduce un enlace HTTPS a un vídeo público de una plataforma compatible.");
  const selectedFile = input.filePath ? await validateLocalSource(input.filePath, "file") : undefined;
  return withReferences(ws, async () => {
    try {
      const source = link ? { kind: "link" as const, ...link } : await stageReferenceFile(ws.dir, referenceId, selectedFile!);
      const now = nowIso();
      const reference = StyleReference.parse({ id: referenceId, businessId: (await ws.business()).id, source, userBrief,
        status: "pending", createdAt: now, updatedAt: now });
      await writeJson(recordPath(ws, referenceId), reference);
      const { job } = await ws.createJob({ type: "analyze_reference", input: AnalyzeReferenceInput.parse({
        referenceId, source, userBrief, transcriptModel: input.transcriptModel,
      }), idempotencyKey: "style-reference:" + referenceId });
      return { reference, job };
    } catch (error) {
      await rm(ws.p("references", referenceId), { recursive: true, force: true });
      throw error;
    }
  });
}

export async function runStyleReference(ws: Workspace, job: Job, onProgress: ProgressFn) {
  const { referenceId } = AnalyzeReferenceInput.parse(job.input);
  return withReferences(ws, async () => {
    const reference = await getStyleReference(ws, referenceId).catch((error) => {
      if (isMissing(error)) throw new ReferenceError("reference_deleted", "La referencia se eliminó.");
      throw error;
    });
    if (reference.status === "ready" || reference.status === "awaiting_visual") return { referenceId, status: reference.status };
    const marker = ws.p("references", referenceId, ".cancelled");
    const controller = new AbortController();
    const check = () => { void exists(marker).then((cancelled) => { if (cancelled) controller.abort(); }); };
    const timer = setInterval(check, 250).unref();
    try {
      if (await exists(marker)) controller.abort();
      controller.signal.throwIfAborted();
      await changeStyleReference(ws, referenceId, (current) => ({ ...current, error: undefined,
        status: current.source.kind === "link" ? "downloading" : "analysing" }));
      let analysing: Promise<unknown> | undefined;
      try {
        const result = await analyzeReference(ws.dir, job.input, { signal: controller.signal, onProgress(progress, label) {
          if (progress >= .20) analysing ??= changeStyleReference(ws, referenceId, (current) => ({ ...current, status: "analysing" }));
          onProgress(progress, label);
        } });
        await analysing;
        const { downloadedAt, ...measured } = result;
        await changeStyleReference(ws, referenceId, (current) => ({ ...current, ...measured, status: "awaiting_visual",
          source: current.source.kind === "link" ? { ...current.source, downloadedAt } : current.source }));
      } finally {
        await analysing;
      }
    } catch (error) {
      if (controller.signal.aborted) throw new ReferenceError("reference_deleted", "Se canceló el análisis de la referencia.");
      if (error instanceof ReferenceError) {
        await changeStyleReference(ws, referenceId, (current) => ({ ...current, status: "failed", error: error.message }));
        throw error;
      }
      const message = "No se pudo analizar la referencia en este equipo.";
      await changeStyleReference(ws, referenceId, (current) => ({ ...current, status: "failed", error: message }));
      throw new ReferenceError("reference_analysis", message, true);
    } finally {
      clearInterval(timer);
    }
    return { referenceId, status: "awaiting_visual" };
  });
}

export async function recordStyleAnalysis(ws: Workspace, id: string, visualInput: unknown, name?: string, expectedVersion?: number) {
  const visual = StyleVisualAnalysis.parse(visualInput);
  return withReferences(ws, () => changeStyleReference(ws, id, (reference) => {
    if (!["awaiting_visual", "ready"].includes(reference.status) || !reference.metrics) {
      throw new WorkspaceError("invalid", "Espera a que termine el análisis de la referencia.");
    }
    return { ...reference, visual, profile: reference.profile ?? deriveStyleProfile(reference, visual, name), status: "ready" };
  }, expectedVersion));
}

export async function updateStyleProfile(ws: Workspace, id: string, input: unknown, expectedVersion: number) {
  const profile = StyleProfile.parse(input);
  return withReferences(ws, () => changeStyleReference(ws, id, (reference) => {
    if (reference.status !== "ready") throw new WorkspaceError("invalid", "Registra el análisis visual antes de editar el perfil.");
    return { ...reference, profile };
  }, expectedVersion));
}

export async function saveBusinessStyle(ws: Workspace, name: string, referenceId?: string, profile?: StyleProfile) {
  return withReferences(ws, async () => {
    const reference = referenceId ? await getStyleReference(ws, referenceId) : undefined;
    if (reference && reference.status !== "ready") throw new WorkspaceError("invalid", "La referencia aún no está lista.");
    const source = profile ?? reference?.profile;
    if (!source) throw new WorkspaceError("invalid", "Selecciona una referencia lista o proporciona un perfil.");
    const now = nowIso();
    const style = BusinessStyle.parse({ id: newId("businessStyle"), businessId: (await ws.business()).id,
      name, profile: { ...source, name }, referenceIds: referenceId ? [referenceId] : [], createdAt: now, updatedAt: now });
    await ws.updatePreferences((prefs) => ({ ...prefs, styles: [...(prefs.styles ?? []), style] }));
    return style;
  });
}

export async function resolveContentStyle(ws: Workspace, content: Pick<ContentItem, "styleId" | "styleReferenceId">,
  prefs?: Preferences): Promise<RenderStyle | undefined> {
  const { styleId, styleReferenceId } = StyleSelection.parse(content);
  if (styleId) {
    const businessId = (await ws.business()).id;
    const style = (prefs ?? await ws.preferences()).styles?.find((item) => item.id === BusinessStyleId.parse(styleId) && item.businessId === businessId);
    return style ? { styleId, profile: style.profile, applied: [] } : undefined;
  }
  if (styleReferenceId) {
    const reference = await getStyleReference(ws, styleReferenceId).catch((error) => { if (!isMissing(error)) throw error; });
    return reference ? referenceRenderStyle(reference) : undefined;
  }
}

export async function requireContentStyle(ws: Workspace, input: Pick<ContentItem, "styleId" | "styleReferenceId">) {
  const selection = StyleSelection.parse(input);
  if ((selection.styleId || selection.styleReferenceId) && !await resolveContentStyle(ws, selection)) throw missing();
  return selection;
}

export async function applyStyleToContent(ws: Workspace, contentId: string, input: Pick<ContentItem, "styleId" | "styleReferenceId">) {
  return withReferences(ws, async () => {
    const style = await requireContentStyle(ws, input);
    return ws.updateContent(contentId, (current) => ({ ...current, styleId: style.styleId, styleReferenceId: style.styleReferenceId }));
  });
}

export async function deleteStyleReference(ws: Workspace, id: string) {
  await getStyleReference(ws, id);
  await writeJson(ws.p("references", id, ".cancelled"), true);
  return withReferences(ws, async () => {
    await rm(ws.p("references", StyleReferenceId.parse(id)), { recursive: true, force: true });
    const jobs = (await ws.jobs()).filter((job) => job.type === "analyze_reference" && job.input.referenceId === id);
    for (const job of jobs) {
      await ws.updateJob(job.id, {
        input: {}, result: undefined, error: undefined,
        ...(["queued", "analyzing", "processing"].includes(job.status) ? { status: "cancelled" as const } : {}),
      }).catch((error: unknown) => {
        if (!(error instanceof WorkspaceError) || error.code !== "invalid_transition") throw error;
        return ws.updateJob(job.id, { input: {}, result: undefined, error: undefined });
      });
    }
    for (const content of (await ws.contents()).filter((item) => item.styleReferenceId === id)) {
      await ws.updateContent(content.id, (current) => current.styleReferenceId === id ? { ...current, styleReferenceId: undefined } : current);
    }
    if ((await ws.preferences()).styles?.some((style) => style.referenceIds.includes(id))) {
      await ws.updatePreferences((prefs) => ({ ...prefs, styles: prefs.styles?.map((style) => style.referenceIds.includes(id)
        ? { ...style, referenceIds: style.referenceIds.filter((referenceId) => referenceId !== id), version: style.version + 1, updatedAt: nowIso() } : style) }));
    }
    return { deleted: true as const };
  });
}
