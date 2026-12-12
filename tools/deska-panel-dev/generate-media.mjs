import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

if (!process.argv[2]) {
  console.error("Indica la ruta al final.mp4 autorizado como primer argumento.");
  process.exit(1);
}

const source = resolve(process.argv[2]);
const folder = fileURLToPath(new URL("../../apps/deska-panel/media/", import.meta.url));
const clip = resolve(folder, "review.mp4");
if (source.toLowerCase() === clip.toLowerCase()) {
  throw new Error("El origen debe estar fuera de la ruta de salida review.mp4.");
}
statSync(source);
mkdirSync(folder, { recursive: true });

function ffmpeg(...args) {
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], {
    cwd: folder,
    stdio: "inherit",
  });
}

// The opening oven and prep shots precede the shots showing the shirt logo.
ffmpeg(
  "-ss", "0.15", "-i", source, "-t", "5", "-vf", "scale=720:1280,setsar=1",
  "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "fast",
  "-crf", "23", "-maxrate", "3M", "-bufsize", "1M",
  "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", clip,
);
if (statSync(clip).size > 3_000_000) {
  rmSync(clip);
  throw new Error("El clip supera el límite de 3 MB.");
}
ffmpeg("-ss", "0.6", "-i", clip, "-frames:v", "1", "-q:v", "3", "review-poster.jpg");
ffmpeg("-ss", "4", "-i", clip, "-frames:v", "1", "-vf", "scale=180:320", "review-02.jpg");
