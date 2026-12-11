import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { execute } from "./config.ts";

export async function doctor(directory: string) {
  const results = await Promise.all([
    Promise.resolve({ check: "Node.js", ok: Number(process.versions.node.split(".")[0]) >= 24, detail: process.version }),
    command("FFmpeg", "ffmpeg", ["-version"]),
    command("ffprobe", "ffprobe", ["-version"]),
    command("Python + faster-whisper", process.env.MOS_PYTHON || "python",
      ["-c", "import faster_whisper; import sys; print(sys.version.split()[0])"]),
    writeCheck(directory),
  ]);
  console.table(results);
  if (results.some((result) => !result.ok)) process.exitCode = 1;
}

async function command(check: string, program: string, args: string[]) {
  try {
    const { stdout } = await execute(program, args, { timeout: 15_000, windowsHide: true });
    return { check, ok: true, detail: stdout.split(/\r?\n/, 1)[0] };
  } catch {
    return { check, ok: false, detail: "No disponible o no se pudo ejecutar." };
  }
}

async function writeCheck(directory: string) {
  let scratch: string | undefined;
  try {
    scratch = await mkdtemp(join(directory, ".mos-doctor-"));
    await writeFile(join(scratch, "probe"), "", { flag: "wx" });
    await rm(join(scratch, "probe"));
    return { check: "Escritura", ok: true, detail: directory };
  } catch {
    return { check: "Escritura", ok: false, detail: directory };
  } finally {
    if (scratch) {
      await rm(join(scratch, "probe"), { force: true }).catch(() => undefined);
      await rm(scratch, { force: true }).catch(() => undefined);
    }
  }
}

