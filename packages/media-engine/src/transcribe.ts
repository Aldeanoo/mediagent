import { AssetId, Transcript, type MediaEngine } from "@mos/schemas";
import { runPython } from "./python-worker.ts";
import { original } from "./video.ts";

export const transcribe: MediaEngine["transcribe"] = async (asset, opts, onProgress) => {
  const id = AssetId.parse(asset.id);
  const input = original(asset);
  const args = ["transcribe", "--input", input, "--asset-id", id, "--out", "-"];
  if (opts.language) args.push("--language", opts.language.toLowerCase().split(/[-_]/)[0]!);
  if (opts.model) args.push("--model", opts.model);
  let progress = 0;
  let previousLabel = "";
  const result = await runPython(args, {
    onErrorLine: (line) => {
      if (!onProgress || !line.startsWith("MOS_PROGRESS ")) return;
      const update = JSON.parse(line.slice("MOS_PROGRESS ".length)) as { progress: number; label: string };
      const next = Math.max(progress, Math.min(1, update.progress));
      if (next !== progress || previousLabel !== update.label) {
        progress = next;
        previousLabel = update.label;
        onProgress(progress, previousLabel);
      }
    },
  });
  const { createdAt: _createdAt, ...record } = Transcript.parse(JSON.parse(result));
  return record;
};
