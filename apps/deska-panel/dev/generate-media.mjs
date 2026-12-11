import { mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const folder = fileURLToPath(new URL("../media/", import.meta.url));
mkdirSync(folder, { recursive: true });

function ffmpeg(...args) {
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], {
    cwd: folder,
    stdio: "inherit",
  });
}

ffmpeg(
  "-f", "lavfi", "-i", "testsrc=size=720x1280:rate=25",
  "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000",
  "-t", "5", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "fast",
  "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", "spike.mp4",
);
ffmpeg("-ss", "0.5", "-i", "spike.mp4", "-frames:v", "1", "-vf", "scale=180:320", "spike-01.jpg");
ffmpeg("-ss", "3", "-i", "spike.mp4", "-frames:v", "1", "-vf", "scale=180:320", "spike-02.jpg");
