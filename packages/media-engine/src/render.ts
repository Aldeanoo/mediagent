import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { EditPlan, RenderKind, type MediaEngine, type RenderContext } from "@mos/schemas";
import { sampleTimes } from "./contact-sheet.ts";
import { mediaFacts, probe, readMedia } from "./probe.ts";
import { ffmpeg, ffmpegBase, progressReader, run } from "./process.ts";
import { buildAss } from "./subtitles.ts";
import { cardFrames, clipFrames, contentFrames, durationSec, outputSize, resolveAssets } from "./timeline.ts";
import { aac, checkOutputs, draftPath, encodeH264, fileInput, frameArgs, inside, mp4, original, videoFilters, videoThreads, writeOutput } from "./video.ts";

function cropFilters(crop: EditPlan["clips"][number]["crop"], width: number, height: number): string[] {
  const rect = typeof crop === "string" ? [] : [
    "crop=w=2*floor(iw*" + crop.w + "/2):h=2*floor(ih*" + crop.h + "/2):x=iw*" + crop.x + ":y=ih*" + crop.y + ":exact=1",
  ];
  const aspect = width + "/" + height;
  return [...rect, "crop=w=2*floor(min(iw\\,ih*" + aspect + ")/2):h=2*floor(min(ih\\,iw/(" + aspect + "))/2):exact=1"];
}

function tempo(speed: number): string[] {
  if (speed < 0.5) return ["atempo=0.5", "atempo=" + (speed / 0.5)];
  if (speed > 2) return ["atempo=2", "atempo=" + (speed / 2)];
  return speed === 1 ? [] : ["atempo=" + speed];
}

const silence = "anullsrc=r=48000:cl=stereo";
const audioFormat = "aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo";

function timedAudio(input: number, duration: number, speed: number, volume: number) {
  return [
    "[" + input + ":a:0]aresample=48000:async=1:first_pts=0",
    ...tempo(speed), "volume=" + volume + "dB", audioFormat, "apad", "atrim=duration=" + duration, "asetpts=PTS-STARTPTS",
  ].join(",");
}

function graphPath(path: string): string {
  // The ASS filename passes through both the filter option and graph parsers.
  const portable = process.platform === "win32" ? path.replace(/\\/g, "/") : path;
  return portable.replace(/[\\':]/g, "\\$&").replace(/[\\'[\];,]/g, "\\$&");
}

export function musicInput(plan: EditPlan, ctx: RenderContext): string | undefined {
  if (!plan.music) return;
  if (ctx.musicPath) return ctx.musicPath;
  if (plan.music.source !== "local") throw new Error("Falta el archivo local de la pista seleccionada.");
  const path = resolve(ctx.workspaceDir, plan.music.trackRef);
  inside(ctx.workspaceDir, path);
  return path;
}

export const render: MediaEngine["render"] = async (inputPlan, kind, ctx) => {
  const plan = EditPlan.parse(inputPlan);
  RenderKind.parse(kind);
  ctx.signal?.throwIfAborted();
  const started = performance.now();
  const commands: string[][] = [];
  const assets = await resolveAssets(plan, ctx);
  const size = outputSize(plan, kind, ctx, assets);
  const duration = durationSec(plan);
  const contentDuration = contentFrames(plan) / plan.fps;
  const music = musicInput(plan, ctx);
  const closing = plan.closingCard.enabled ? ctx.closingCardPath : undefined;
  if (plan.closingCard.enabled && !closing) throw new Error("Falta la tarjeta de cierre.");
  const sources = [...Array.from(assets.values(), original), ...(music ? [music] : []), ...(closing ? [closing] : [])];
  const outputPath = join(ctx.outDir, kind + ".mp4");
  const relativePath = inside(ctx.workspaceDir, outputPath);
  const posterPath = join(ctx.outDir, kind === "preview" ? "poster.jpg" : "final-poster.jpg");
  const storyboardDir = join(ctx.outDir, kind === "preview" ? "storyboard" : "final-storyboard");
  const storyboardTimes = sampleTimes(duration, Math.min(10, Math.max(1, Math.ceil(duration / 2))));
  const storyboardPaths = storyboardTimes.map((_, index) => join(storyboardDir, String(index + 1).padStart(2, "0") + ".jpg"));
  const assPath = join(ctx.outDir, kind + ".ass");
  const filterPath = join(ctx.outDir, kind + ".ffgraph");
  await checkOutputs([outputPath, posterPath, ...storyboardPaths, assPath, filterPath], sources);
  await mkdir(storyboardDir, { recursive: true });

  const args = [...ffmpegBase, "-filter_complex_threads", "4", "-progress", "pipe:1"];
  const graph: string[] = [];
  const tracks: string[] = [];
  for (const [index, clip] of plan.clips.entries()) {
    const asset = assets.get(clip.assetId)!;
    const frames = clipFrames(clip, plan.fps);
    const length = frames / plan.fps;
    args.push(...videoThreads, "-ss", String(clip.start), "-t", String(clip.end - clip.start),
      ...fileInput, "-i", original(asset));
    const filter = [
      "setpts=(PTS-STARTPTS)/" + clip.speed, "fps=" + plan.fps + ":start_time=0",
      ...cropFilters(clip.crop, size.width, size.height),
      ...videoFilters(asset.probe.hdr, size.width, size.height),
      ...(plan.colorProfile === "warm-natural" ? [
        "colorbalance=rs=0.025:gs=0.008:bs=-0.024:rm=0.02:bm=-0.02:pl=1", "format=yuv420p",
      ] : []),
      "tpad=stop_mode=clone:stop=" + frames, "trim=end_frame=" + frames, "setpts=N/(" + plan.fps + "*TB)",
    ];
    graph.push("[" + index + ":V:0]" + filter.join(",") + "[v" + index + "]");
    const audio = clip.keepAudio && asset.probe.hasAudio
      ? timedAudio(index, length, clip.speed, clip.volumeDb)
      : silence + ",atrim=duration=" + length + "," + audioFormat;
    graph.push(audio + "[a" + index + "]");
    tracks.push("[v" + index + "][a" + index + "]");
  }

  const closingIndex = plan.clips.length;
  if (closing) {
    const frames = cardFrames(plan);
    const length = frames / plan.fps;
    const card = mediaFacts(await readMedia(closing, ctx.signal));
    args.push(...videoThreads, "-t", String(length), ...fileInput, "-i", closing);
    const fitScale = "scale=" + size.width + ":" + size.height +
      ":force_original_aspect_ratio=decrease:force_divisible_by=2";
    const fitPad = "pad=" + size.width + ":" + size.height + ":(ow-iw)/2:(oh-ih)/2";
    graph.push("[" + closingIndex + ":V:0]setpts=PTS-STARTPTS," + fitScale +
      // Pad after converting to SDR, so the background is also in the output color space.
      "," + videoFilters(card.hdr, "iw", "ih").join(",") + "," + fitPad +
      ",tpad=stop_mode=clone:stop_duration=" + length +
      ",fps=" + plan.fps + ",trim=end_frame=" + frames + ",setpts=N/(" + plan.fps + "*TB)[card]");
    graph.push((card.hasAudio ? timedAudio(closingIndex, length, 1, 0) : silence + ",atrim=duration=" + length + "," + audioFormat) + "[cardaudio]");
    tracks.push("[card][cardaudio]");
  }
  graph.push(tracks.join("") + "concat=n=" + tracks.length + ":v=1:a=1[cut][voice]");
  const ass = await buildAss(plan, ctx, assets, size);
  if (ass) {
    await writeOutput(assPath, (draft) => writeFile(draft, ass, "utf8"));
    graph.push("[cut]ass=filename=" + graphPath(assPath) + "[pictured]");
  } else {
    graph.push("[cut]null[pictured]");
  }

  let mixed = "voice";
  if (music && plan.music) {
    const musicIndex = closingIndex + Number(Boolean(closing));
    args.push("-stream_loop", "-1", "-t", String(duration), ...fileInput, "-i", music);
    graph.push("[" + musicIndex + ":a:0]" + audioFormat + ",asetpts=PTS-STARTPTS,volume=" + plan.music.gainDb + "dB[bed]");
    const attenuation = Math.min(38, Math.abs(plan.music.duckUnderVoiceDb));
    if (attenuation > 0) {
      const threshold = 10 ** ((-20 - attenuation / 0.875) / 20);
      graph.push("[voice]asplit[main][key]");
      graph.push("[bed][key]sidechaincompress=threshold=" + threshold + ":ratio=8:attack=18:release=280[ducked]");
      graph.push("[main][ducked]amix=inputs=2:duration=first:normalize=0[mixed]");
    } else {
      graph.push("[voice][bed]amix=inputs=2:duration=first:normalize=0[mixed]");
    }
    mixed = "mixed";
  }
  graph.push("[" + mixed + "]loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000,apad,atrim=duration=" + duration + "[sound]");
  await writeOutput(filterPath, (draft) => writeFile(draft, graph.join(";\n"), "utf8"));

  const outputs = [outputPath, posterPath, ...storyboardPaths].map((path) => ({ path, draft: draftPath(path) }));
  const [video, poster, ...frames] = outputs;
  let progress = 0;
  const report = (value: number, label?: string) => {
    if (value >= progress) ctx.onProgress?.(progress = value, label);
  };
  report(0, "Renderizando desde los originales");
  try {
    const encoder = await encodeH264([...args, "-/filter_complex", filterPath, "-map", "[pictured]", "-map", "[sound]"],
      [...aac, ...mp4, "-t", String(duration), video!.draft], {
        preview: kind === "preview", signal: ctx.signal, commands,
        onLine: progressReader(duration, (value) => report(value * 0.9, "Renderizando desde los originales")),
      });
    const still = async (time: number, path: string) => {
      const argv = frameArgs(video!.draft, time, path);
      commands.push(argv);
      await run(ffmpeg, argv, { signal: ctx.signal });
    };
    await still(Math.min(1, contentDuration / 3), poster!.draft);
    for (const [index, frame] of frames.entries()) {
      await still(storyboardTimes[index]!, frame.draft);
      report(0.9 + 0.09 * (index + 1) / frames.length, "Extrayendo storyboard");
    }
    const result = await probe(video!.draft);
    ctx.signal?.throwIfAborted();
    for (const { path, draft } of [...outputs.slice(1), video!]) {
      await mkdir(dirname(path), { recursive: true });
      await rename(draft, path);
    }
    report(1, "Render listo");
    return {
      deliverable: {
        kind, path: relativePath, location: "local", mime: "video/mp4",
        ...size, durationSec: result.probe.durationSec, sizeBytes: result.sizeBytes, sha256: result.sha256,
        encoder, renderSeconds: (performance.now() - started) / 1000,
      },
      outputPath, posterPath, storyboardPaths, commands,
    };
  } finally {
    await Promise.all(outputs.map(({ draft }) => rm(draft, { force: true })));
  }
};
