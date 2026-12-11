import { copyFile, mkdir, realpath, rename, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { assertRenderFile, digestRenderData, hashFile } from "@mos/media-engine";
import { RevisionRenderInputs, type EditPlan, type Preferences, type Revision } from "@mos/schemas";
import { ensureInside, exists, Workspace, WorkspaceError } from "@mos/workspace";

export function pinnedRenderFile(ws: Workspace, sha256: string) {
  return ws.p("inventory", "render-inputs", sha256);
}

async function pinWorkspaceFile(ws: Workspace, path: string | undefined, label: string) {
  if (!path) throw new WorkspaceError("invalid", `Falta el archivo local de ${label}.`);
  const root = await realpath(ws.dir);
  const input = ensureInside(root, await realpath(ensureInside(ws.dir, resolve(ws.dir, path))));
  const sha256 = await hashFile(input);
  const target = pinnedRenderFile(ws, sha256);
  await mkdir(dirname(target), { recursive: true });
  ensureInside(root, await realpath(dirname(target)));
  if (await exists(target)) {
    await assertRenderFile(ensureInside(root, await realpath(target)), sha256, label);
    return sha256;
  }
  const draft = target + "." + randomUUID() + ".tmp";
  try {
    await copyFile(input, draft);
    await assertRenderFile(draft, sha256, label);
    await rename(draft, target);
  } finally {
    await rm(draft, { force: true });
  }
  return sha256;
}

export async function captureRevisionInputs(ws: Workspace, plan: EditPlan, prefs: Preferences, model?: string) {
  const language = plan.subtitles.language ?? prefs.editing.subtitles.language ?? (await ws.business()).languages.content;
  const selection = plan.subtitles.enabled || plan.requireNarrationContinuity ? await ws.transcriptSelection({ language, model }) : undefined;
  const assets = [];
  for (const assetId of new Set(plan.clips.map((clip) => clip.assetId))) {
    const asset = await ws.asset(assetId);
    const needsTranscript = selection && asset.probe.hasAudio && (plan.requireNarrationContinuity ||
      plan.clips.some((clip) => clip.assetId === assetId && clip.keepAudio));
    const transcript = needsTranscript ? await ws.transcript(assetId, selection) : null;
    if (needsTranscript && !transcript) {
      throw new WorkspaceError("invalid", `Falta la transcripción fijada (${selection.language}, ${selection.model}) de ${assetId}.`);
    }
    assets.push({ assetId, sha256: asset.sha256, transcript });
  }
  if (plan.music?.source === "epidemic") {
    throw new WorkspaceError("invalid", "Selecciona la pista autorizada descargada como archivo local para fijar sus bytes.");
  }
  return RevisionRenderInputs.parse({
    schemaVersion: 1,
    planSha256: digestRenderData(plan),
    preferencesVersion: prefs.version,
    editing: prefs.editing,
    assets,
    closingCardSha256: plan.closingCard.enabled ? await pinWorkspaceFile(ws, prefs.editing.closingCard.assetPath, "la tarjeta de cierre") : undefined,
    musicSha256: plan.music ? await pinWorkspaceFile(ws, plan.music.trackRef, "la música") : undefined,
  });
}

export async function assertReviewedPreview(ws: Workspace, revision: Revision) {
  if (!revision.renderInputs) throw missingRenderInputs();
  const preview = revision.preview;
  if (!preview?.path || !preview.qa?.passed || preview.qa.fileSha256 !== preview.sha256 ||
    preview.renderInputsSha256 !== digestRenderData(revision.renderInputs)) {
    throw Object.assign(new Error("La preview carece de una verificación vinculada a sus bytes e insumos."), { code: "invalid_render_inputs" });
  }
  await assertRenderFile(ws.p(preview.path), preview.sha256, "Preview");
}

export function missingRenderInputs() {
  return Object.assign(new Error("La revisión antigua carece de insumos fijados. Crea y revisa una nueva preview para generar un final verificable."), { code: "render_inputs_missing" });
}
