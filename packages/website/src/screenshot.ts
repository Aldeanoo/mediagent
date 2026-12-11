import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { captureChromium } from "./chromium.ts";
import { previewSite } from "./preview.ts";

async function browserExecutable(): Promise<string> {
  if (process.env.MOS_WEBSITE_BROWSER) return process.env.MOS_WEBSITE_BROWSER;
  const paths = process.platform === "win32" ? [
    join(process.env.ProgramFiles ?? "C:/Program Files", "Google/Chrome/Application/chrome.exe"),
    join(process.env["ProgramFiles(x86)"] ?? "C:/Program Files (x86)", "Microsoft/Edge/Application/msedge.exe"),
  ] : [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ];
  for (const path of paths) {
    if (await access(path).then(() => true, () => false)) return path;
  }
  throw new Error("No se encontró Chromium. Configura MOS_WEBSITE_BROWSER para generar la captura.");
}

/** Capture one viewport from the built site, with an isolated Chromium profile. */
export async function captureWebsite(
  distDir: string,
  output: string,
  viewport: { width: number; height: number },
) {
  const executable = await browserExecutable();
  const server = await previewSite({ distDir, port: 0 });
  let temporary: string | undefined;
  try {
    temporary = await mkdtemp(join(tmpdir(), "mos-website-"));
    const { png, scrollWidth } = await captureChromium(executable, temporary, server.url, viewport);
    const image = sharp(png);
    if (output.endsWith(".jpg")) {
      await image.resize({ width: 900, withoutEnlargement: true }).jpeg({ quality: 76, mozjpeg: true }).toFile(output);
    } else {
      await image.toFile(output);
    }
    return { scrollWidth };
  } finally {
    await server.close();
    if (temporary) await rm(temporary, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
}
