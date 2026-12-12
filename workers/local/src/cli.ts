import { readFile } from "node:fs/promises";
import { shutdownMediaWorkers } from "@mos/media-engine";
import { EditingPreferences, Job, MediaAsset, Transcript } from "@mos/schemas";
import { z } from "zod";
import { runJob } from "./index.ts";

const cliInput = z.object({
  job: Job,
  workspaceDir: z.string(),
  assets: z.array(MediaAsset).default([]),
  transcripts: z.array(Transcript).default([]),
  render: z.object({
    outDir: z.string(), editing: EditingPreferences,
    closingCardPath: z.string().optional(), musicPath: z.string().optional(),
  }).optional(),
});

try {
  const [request, ...rest] = process.argv.slice(2).filter((value) => value !== "--");
  if (!request || rest.length) throw new Error("Uso: pnpm --filter @mos/worker-local start <solicitud.json>");
  const json = (await readFile(request, "utf8")).replace(/^\uFEFF/, "");
  const { job, workspaceDir, assets, transcripts, render } = cliInput.parse(JSON.parse(json));
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  const byAsset = new Map(transcripts.map((transcript) => [transcript.assetId, transcript]));
  const getAsset = async (id: string) => {
    const asset = byId.get(id);
    if (!asset) throw new Error("Falta el recurso " + id + " en la solicitud.");
    return asset;
  };
  const getTranscript = async (id: string) => byAsset.get(id) ?? null;
  const abort = new AbortController();
  process.once("SIGINT", () => abort.abort());
  process.once("SIGTERM", () => abort.abort());
  const output = await runJob(job, {
    workspaceDir, getAsset, signal: abort.signal,
    getRenderContext: render ? async () => ({ ...render, workspaceDir, getAsset, getTranscript }) : undefined,
    onProgress: (progress, label) => process.stderr.write(JSON.stringify({ progress, label }) + "\n"),
  });
  process.stdout.write(JSON.stringify(output, null, 2) + "\n");
} catch (error) {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + "\n");
  process.exitCode = 1;
} finally {
  await shutdownMediaWorkers().catch(() => {});
}
