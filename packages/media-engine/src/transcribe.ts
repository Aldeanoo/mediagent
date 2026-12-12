import { AssetId, Transcript, type MediaEngine } from "@mos/schemas";
import { runPython } from "./python-worker.ts";
import { original } from "./video.ts";
import { getDefaultWhisperClient } from "./whisper-client.ts";

export const transcribe: MediaEngine["transcribe"] = async (asset, opts, onProgress) => {
  const id = AssetId.parse(asset.id);
  const input = original(asset);
  const language = opts.language ? opts.language.toLowerCase().split(/[-_]/)[0]! : undefined;
  const model = opts.model || undefined;

  if (process.env.MOS_WHISPER_PERSISTENT === "0") {
    const args = ["transcribe", "--input", input, "--asset-id", id, "--out", "-"];
    if (language) args.push("--language", language);
    if (model) args.push("--model", model);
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
  }

  const raw = await getDefaultWhisperClient().transcribe(
    {
      input,
      assetId: id,
      language,
      model,
      device: process.env.MOS_WHISPER_DEVICE || undefined,
    },
    { onProgress },
  );
  const { createdAt: _createdAt, ...record } = Transcript.parse(raw);
  return record;
};
