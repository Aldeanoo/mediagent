import { access, copyFile, mkdir, mkdtemp, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { RenderKind, type EditPlan, type MediaEngine } from "@mos/schemas";
import { buildBlurMaskFilters } from "./blur-masks.ts";
import { sampleTimes } from "./contact-sheet.ts";
import {
  cacheKey, derivativeCacheDisabled, fileFingerprint, lookupAudioMixCache, storeAudioMixCache,
} from "./derivative-cache.ts";
import { detectHardware } from "./hardware.ts";
import { masterFilter } from "./loudness.ts";
import { probe } from "./probe.ts";
import { ffmpeg, ffmpegBase, progressReader, run } from "./process.ts";
import { buildAss } from "./subtitles.ts";
import { renderReceipt, renderReceiptPath } from "./render-receipt.ts";
import { cardFrames, clipFrames, contentFrames, durationSec, outputSize } from "./timeline.ts";
import { EnginePlanError, inspectPlan } from "./validate.ts";
import { aac, checkOutputs, colorParams, cudaDecode, cudaVideo, draftPath, encodeH264, fileInput, frameArgs, inside, mp4, original, videoFilters, videoThreads, writeOutput } from "./video.ts";

function cropFilters(crop: EditPlan["clips"][number]["crop"], width: number, height: number): string[] {
  const rect = typeof crop === "string" ? [] : [
    "crop=w=2*floor(iw*" + crop.w + "/2):h=2*floor(ih*" + crop.h + "/2):x=iw*" + crop.x + ":y=ih*" + crop.y + ":exact=1",
  ];
  const aspect = width + "/" + height;
  return [...rect, "crop=w=2*floor(min(iw\\,ih*" + aspect + ")/2):h=2*floor(min(ih\\,iw/(" + aspect + "))/2):exact=1"];
}

function referenceGrade(grade: EditPlan["styleGrade"]): string[] {
  if (!grade) return [];
  const { brightness = 0, contrast = 0, saturation = 0, warmth = 0 } = grade;
  const filters = [];
  if (brightness || contrast || saturation) filters.push(
    "eq=brightness=" + brightness + ":contrast=" + (1 + contrast) + ":saturation=" + (1 + saturation),
  );
  if (warmth) filters.push("colorbalance=rm=" + warmth + ":bm=" + (-warmth));
  return filters.length ? [...filters, "format=yuv420p", colorParams] : [];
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

export const render: MediaEngine["render"] = async (inputPlan, kind, ctx) => {
  RenderKind.parse(kind);
  ctx.signal?.throwIfAborted();
  const started = performance.now();
  const commands: string[][] = [];
  const inspected = await inspectPlan(inputPlan, ctx);
  if (!inspected.ok) throw new EnginePlanError(inspected.errors);
  const { plan, assets, music, closing } = inspected;
  const size = outputSize(plan, kind, ctx, assets);
  const duration = durationSec(plan);
  const contentDuration = contentFrames(plan) / plan.fps;
  const sources = [...Array.from(assets.values(), original), ...(music ? [music] : []), ...(closing ? [closing.path] : [])];
  const outputPath = join(ctx.outDir, kind + ".mp4");
  const relativePath = inside(ctx.workspaceDir, outputPath);
  const preservePreview = kind === "final" && await access(join(ctx.outDir, "preview.mp4")).then(() => true, () => false);
  const posterPath = join(ctx.outDir, preservePreview ? "final-poster.jpg" : "poster.jpg");
  const storyboardDir = join(ctx.outDir, preservePreview ? "final-storyboard" : "storyboard");
  const storyboardTimes = sampleTimes(duration, Math.min(10, Math.max(1, Math.ceil(duration / 2))));
  const storyboardPaths = storyboardTimes.map((_, index) => join(storyboardDir, String(index + 1).padStart(2, "0") + ".jpg"));
  const assPath = join(ctx.outDir, kind + ".ass");
  const filterPath = join(ctx.outDir, kind + ".ffgraph");
  const audioFilterPath = join(ctx.outDir, kind + "-audio.ffgraph");
  await checkOutputs([outputPath, posterPath, ...storyboardPaths, assPath, filterPath, audioFilterPath, renderReceiptPath(outputPath)], sources);
  await mkdir(storyboardDir, { recursive: true });

  const args = [...ffmpegBase, "-filter_complex_threads", "4", "-progress", "pipe:1"];
  const videoInputs: Array<{ args: string[]; cuda: boolean }> = [];
  const audioArgs = [...ffmpegBase, "-filter_complex_threads", "2"];
  const graph: string[] = [];
  const audioGraph: string[] = [];
  const styleFilters = referenceGrade(plan.styleGrade);
  const pictures: string[] = [];
  const sounds: string[] = [];
  for (const [index, clip] of plan.clips.entries()) {
    const asset = assets.get(clip.assetId)!;
    const frames = clipFrames(clip, plan.fps);
    const length = frames / plan.fps;
    const source = ["-ss", clip.start.toFixed(6), "-t", (clip.end - clip.start).toFixed(6), ...fileInput, "-i", original(asset)];
    videoInputs.push({ args: source, cuda: cudaVideo(asset.probe.videoCodec) });
    audioArgs.push("-vn", "-sn", "-dn", ...source);
    const filter = [
      // Planar input preserves chroma when FFmpeg scales CUDA-decoded SDR frames for grading.
      ...(plan.style?.profile && !asset.probe.hdr
        ? ["format=pix_fmts=yuv420p|yuv420p10le|yuv422p|yuv422p10le|yuv444p|yuv444p10le"] : []),
      "setpts=(PTS-STARTPTS)/" + clip.speed, "fps=" + plan.fps + ":start_time=0",
      ...cropFilters(clip.crop, size.width, size.height),
      ...videoFilters(asset.probe.hdr, size.width, size.height),
      ...(plan.colorProfile === "warm-natural" ? [
        "colorbalance=rs=0.025:gs=0.008:bs=-0.024:rm=0.02:bm=-0.02:pl=0", "format=yuv420p", colorParams,
      ] : []),
      ...styleFilters,
      "tpad=stop_mode=clone:stop=" + frames, "trim=end_frame=" + frames, "setpts=N/(" + plan.fps + "*TB)",
    ];
    graph.push("[" + index + ":V:0]" + filter.join(",") + "[v" + index + "]");
    const audio = clip.keepAudio && asset.probe.hasAudio
      ? timedAudio(index, length, clip.speed, clip.volumeDb)
      : silence + ",atrim=duration=" + length + "," + audioFormat;
    audioGraph.push(audio + "[a" + index + "]");
    pictures.push("[v" + index + "]");
    sounds.push("[a" + index + "]");
  }

  graph.push(pictures.join("") + "concat=n=" + pictures.length + ":v=1:a=0[cut]");
  const closingIndex = plan.clips.length;
  let composed = "cut";
  if (plan.blurMasks.length > 0) {
    graph.push(...buildBlurMaskFilters(plan.blurMasks, composed, "masked", size));
    composed = "masked";
  }
  if (closing) {
    const frames = cardFrames(plan);
    const length = frames / plan.fps;
    const card = closing.probe;
    const source = ["-t", length.toFixed(6), ...fileInput, "-i", closing.path];
    const decoder = closing.videoDecoder ? ["-c:v", closing.videoDecoder] : [];
    videoInputs.push({ args: [...decoder, ...source], cuda: false });
    audioArgs.push("-vn", "-sn", "-dn", ...source);
    const fitScale = "scale=" + size.width + ":" + size.height + ":force_original_aspect_ratio=decrease:force_divisible_by=2";
    const cardInput = "[" + closingIndex + ":V:0]";
    if (card.hdr && closing.hasAlpha) {
      graph.push(cardInput + fitScale + ",format=yuva444p10le,split[cardColor][cardAlpha]");
      graph.push("[cardColor]" + videoFilters(card.hdr, "iw", "ih").join(",") + "[cardSdr]");
      graph.push("[cardAlpha]alphaextract,format=gray[cardMask]");
      graph.push("[cardSdr][cardMask]alphamerge[cardSource]");
    } else {
      const filters = card.hdr
        ? [fitScale, ...videoFilters(card.hdr, "iw", "ih")]
        : [fitScale + ":out_color_matrix=bt709:out_range=tv", "format=yuva420p", colorParams];
      graph.push(cardInput + filters.join(",") + "[cardSource]");
    }
    const pad = closing.hasAlpha ? "" : "pad=" + size.width + ":" + size.height + ":(ow-iw)/2:(oh-ih)/2,";
    const timeBase = "settb=1/" + plan.fps;
    graph.push("[cardSource]" + pad + "setsar=1,setpts=PTS-STARTPTS,fps=" + plan.fps +
      ",tpad=stop_mode=clone:stop=" + frames + ",trim=end_frame=" + frames + "," + timeBase +
      ",setpts=N+" + contentFrames(plan) + "[cardImage]");
    graph.push("[" + composed + "]tpad=stop_mode=clone:stop=" + frames + "," + timeBase + ",setpts=N[cardBase]");
    graph.push("[cardBase][cardImage]overlay=x=(W-w)/2:y=H-h:eof_action=pass:repeatlast=0," + colorParams + "[branded]");
    composed = "branded";
    audioGraph.push((card.hasAudio ? timedAudio(closingIndex, length, 1, 0) : silence + ",atrim=duration=" + length + "," + audioFormat) + "[cardaudio]");
    sounds.push("[cardaudio]");
  }
  audioGraph.push(sounds.join("") + "concat=n=" + sounds.length + ":v=0:a=1[voice]");
  const ass = await buildAss(plan, ctx, assets, size);
  if (ass) {
    await writeOutput(assPath, (draft) => writeFile(draft, ass, "utf8"));
    graph.push("[" + composed + "]ass=filename=" + graphPath(assPath) + "[pictured]");
  } else {
    graph.push("[" + composed + "]null[pictured]");
  }

  const musicIndex = closingIndex + Number(Boolean(closing));
  let mixed = "voice";
  if (music && plan.music) {
    audioArgs.push("-vn", "-sn", "-dn", "-stream_loop", "-1", "-t", String(duration), ...fileInput, "-i", music);
    audioGraph.push("[" + musicIndex + ":a:0]" + audioFormat + ",asetpts=PTS-STARTPTS,volume=" + plan.music.gainDb + "dB[bed]");
    const attenuation = Math.min(38, Math.abs(plan.music.duckUnderVoiceDb));
    if (attenuation > 0) {
      const threshold = 10 ** ((-20 - attenuation / 0.875) / 20);
      audioGraph.push("[voice]asplit[main][key]");
      audioGraph.push("[bed][key]sidechaincompress=threshold=" + threshold + ":ratio=8:attack=18:release=280[ducked]");
      audioGraph.push("[main][ducked]amix=inputs=2:duration=first:normalize=0[mixed]");
    } else {
      audioGraph.push("[voice][bed]amix=inputs=2:duration=first:normalize=0[mixed]");
    }
    mixed = "mixed";
  }
  audioGraph.push("[" + mixed + "]apad,atrim=duration=" + duration + "[mix]");
  await writeOutput(audioFilterPath, (draft) => writeFile(draft, audioGraph.join(";\n"), "utf8"));

  const outputs = [outputPath, posterPath, ...storyboardPaths].map((path) => ({ path, draft: draftPath(path) }));
  const rawAudio = draftPath(join(ctx.outDir, kind + "-mix.wav"));
  const stillsDir = await mkdtemp(join(ctx.outDir, ".mos-stills-"));
  const [video, poster, ...frames] = outputs;
  const totalFrames = contentFrames(plan) + cardFrames(plan);
  const clampFrame = (time: number) => Math.max(0, Math.min(totalFrames - 1, Math.floor(time * plan.fps)));
  const posterTime = Math.min(1, contentDuration / 3);
  const posterFrame = clampFrame(posterTime);
  const storyboardFrames = storyboardTimes.map(clampFrame);
  const uniqueStillFrames = [...new Set([posterFrame, ...storyboardFrames])].sort((a, b) => a - b);
  let progress = 0;
  const report = (value: number, label?: string) => {
    if (value >= progress) ctx.onProgress?.(progress = value, label);
  };
  report(0, "Mezclando el audio");
  try {
    const hw = await detectHardware();
    const [clipFingerprints, musicFp, closingFp] = await Promise.all([
      Promise.all(plan.clips.map(async (clip) => {
        const asset = assets.get(clip.assetId)!;
        return {
          file: await fileFingerprint(original(asset), asset.sha256),
          start: clip.start, end: clip.end, speed: clip.speed,
          keepAudio: clip.keepAudio, volumeDb: clip.volumeDb, hasAudio: asset.probe.hasAudio,
        };
      })),
      music ? fileFingerprint(music) : Promise.resolve(undefined),
      closing ? fileFingerprint(closing.path) : Promise.resolve(undefined),
    ]);
    const audioCacheKey = cacheKey({
      op: "audio-mix-v1",
      toolVersion: hw.ffmpegVersion,
      audioGraph: audioGraph.join(";\n"),
      duration,
      clips: clipFingerprints,
      music: musicFp,
      closing: closingFp && { file: closingFp, hasAudio: closing!.probe.hasAudio, frames: cardFrames(plan) },
    });
    const cachedAudio = await lookupAudioMixCache(ctx.workspaceDir, audioCacheKey, hw.ffmpegVersion);
    let audioInputPath: string;
    let mastering: string;
    if (cachedAudio) {
      audioInputPath = cachedAudio.wavPath;
      mastering = cachedAudio.mastering;
    } else {
      const mixCommand = [...audioArgs, "-/filter_complex", audioFilterPath, "-map", "[mix]",
        "-c:a", "pcm_f32le", "-rf64", "auto", "-map_metadata", "-1", rawAudio];
      commands.push(mixCommand);
      await run(ffmpeg, mixCommand, { signal: ctx.signal });
      mastering = await masterFilter(rawAudio, commands, ctx.signal);
      if (derivativeCacheDisabled()) {
        audioInputPath = rawAudio;
      } else {
        const stored = await storeAudioMixCache(ctx.workspaceDir, audioCacheKey, hw.ffmpegVersion, mastering, async (draft) => {
          await rename(rawAudio, draft).catch(async () => {
            await copyFile(rawAudio, draft);
          });
        });
        audioInputPath = stored.wavPath;
      }
    }
    graph.push("[" + musicIndex + ":a:0]" + mastering + ",apad,atrim=duration=" + duration + "[sound]");
    graph.push("[pictured]split=2[vout][vstills]");
    graph.push("[vstills]select='" + uniqueStillFrames.map((frame) => "eq(n\\," + frame + ")").join("+") + "'[stills]");
    await writeOutput(filterPath, (draft) => writeFile(draft, graph.join(";\n"), "utf8"));
    report(.12, "Renderizando desde los originales");
    const stillsPattern = join(stillsDir, "still-%03d.jpg");
    const encoder = await encodeH264((accelerate) => [
      ...args,
      ...videoInputs.flatMap((source) => [
        ...videoThreads, "-an", "-sn", "-dn",
        ...(accelerate && videoInputs.length <= 8 && source.cuda ? cudaDecode : []), ...source.args,
      ]),
      ...fileInput, "-i", audioInputPath, "-/filter_complex", filterPath, "-map", "[vout]", "-map", "[sound]",
    ],
      [
        ...aac, ...mp4, "-t", String(duration), video!.draft,
        "-map", "[stills]", "-fps_mode", "passthrough", "-f", "image2",
        "-pix_fmt", "yuvj420p", "-color_range", "pc", "-q:v", "2", "-start_number", "0", stillsPattern,
      ], {
        preview: kind === "preview", signal: ctx.signal, commands,
        onLine: progressReader(duration, (value) => report(.12 + value * .78, "Renderizando desde los originales")),
      });
    const stillByFrame = new Map<number, string>();
    for (const [index, frame] of uniqueStillFrames.entries()) {
      const candidate = join(stillsDir, "still-" + String(index).padStart(3, "0") + ".jpg");
      if (await stat(candidate).then((info) => info.size > 0, () => false)) {
        stillByFrame.set(frame, candidate);
      }
    }
    const materializeStill = async (frameIndex: number, time: number, targetDraft: string) => {
      const extracted = stillByFrame.get(frameIndex);
      if (extracted) {
        await copyFile(extracted, targetDraft);
        return;
      }
      const argv = frameArgs(video!.draft, Math.floor(time * plan.fps) / plan.fps, targetDraft);
      commands.push(argv);
      await run(ffmpeg, argv, { signal: ctx.signal });
    };
    await materializeStill(posterFrame, posterTime, poster!.draft);
    for (const [index, frame] of frames.entries()) {
      await materializeStill(storyboardFrames[index]!, storyboardTimes[index]!, frame.draft);
      report(0.9 + 0.09 * (index + 1) / frames.length, "Extrayendo storyboard");
    }
    const result = await probe(video!.draft);
    const receipt = await renderReceipt({
      plan, kind, ctx, assets, ass, music, musicSha256: musicFp?.sha256,
      closing: closing?.path, closingSha256: closingFp?.sha256, fileSha256: result.sha256,
    });
    ctx.signal?.throwIfAborted();
    for (const { path, draft } of [...outputs.slice(1), video!]) {
      await mkdir(dirname(path), { recursive: true });
      await rename(draft, path);
    }
    if (!ass) await rm(assPath, { force: true });
    await writeOutput(renderReceiptPath(outputPath), (draft) => writeFile(draft, JSON.stringify(receipt), "utf8"));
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
    await Promise.all([
      rm(stillsDir, { recursive: true, force: true }),
      ...[rawAudio, ...outputs.map(({ draft }) => draft)].map((draft) => rm(draft, { force: true })),
    ]);
  }
};
