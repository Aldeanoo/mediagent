import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Job, WebsiteBuildResult, newId, websiteArchive } from "@mos/schemas";
import { Workspace } from "@mos/workspace";
import { expect, test, vi } from "vitest";
import { runJob } from "../src/index.ts";

// Windows ships bsdtar with ZIP support. Git Bash can put GNU tar first on PATH.
const windowsTar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:/Windows", "System32", "tar.exe") : undefined;

async function fixture(root: string) {
  const ws = await Workspace.create({
    business: {
      slug: "studio", name: "Studio", isExample: false, location: {}, goals: [], channels: [],
      languages: { ui: "es", content: "it" }, contact: { social: {} }, pending: [],
    },
  }, root);
  const now = new Date().toISOString();
  const job = Job.parse({
    id: newId("job"), businessId: (await ws.business()).id, type: "build_website", status: "processing",
    input: { settings: { locale: "es", menu: [{ name: "Pizza Marinara", price: "12 €" }] } },
    attempts: 2, idempotencyKey: "website-test", createdAt: now, updatedAt: now,
  });
  const deps = {
    workspaceDir: ws.dir,
    getAsset: async () => { throw new Error("Unexpected original access"); },
  };
  return { ws, job, deps };
}

test("archives a reproducible editable Astro project, uploads its exact bytes and rebuilds the extracted source", async () => {
  const root = await mkdtemp(join(tmpdir(), "mos-site-"));
  try {
    const { ws, job, deps } = await fixture(root);
    await writeFile(ws.p("inventory", "contact-sheets", "private-contact-sheet.jpg"), "inventory-fixture");
    const uploadWebsite = vi.fn(async () => {});
    const result = WebsiteBuildResult.parse(await runJob(job, { ...deps, uploadWebsite }));
    expect(result.pages).toContain("/");
    expect(result.zipLocation).toBe("remote");
    const archive = ws.p(result.projectDir, websiteArchive(job.attempts));
    const bytes = await readFile(archive);
    expect(bytes.subarray(0, 4).toString("hex")).toBe("504b0304");
    expect(result.zipSizeBytes).toBe(bytes.length);
    expect(uploadWebsite).toHaveBeenCalledExactlyOnceWith(archive, bytes.length);
    const listing = windowsTar
      ? execFileSync(windowsTar, ["-tf", archive], { encoding: "utf8" })
      : execFileSync("unzip", ["-Z1", archive], { encoding: "utf8" });
    const entries = listing.trim().split(/\r?\n/);
    expect(entries).toEqual(entries.slice().sort());
    expect(entries).toEqual(expect.arrayContaining([
      "dist/index.html", "dist/media/og-image.jpg", "src/data/site.json", "public/media/og-image.jpg",
      "astro.config.mjs", "tsconfig.json", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "README.md",
    ]));
    expect(entries.some((name) => /(?:^|\/)(?:\.[^/]+|node_modules|inventory)(?:\/|$)|private-contact-sheet|\.zip$/.test(name))).toBe(false);

    const repeated = WebsiteBuildResult.parse(await runJob(job, deps));
    expect(repeated.zipLocation).toBe("local");
    expect(await readFile(ws.p(repeated.projectDir, websiteArchive(job.attempts)))).toEqual(bytes);

    const extracted = join(root, "exported");
    await mkdir(extracted);
    if (windowsTar) execFileSync(windowsTar, ["-xf", archive, "-C", extracted]);
    else execFileSync("unzip", ["-q", archive, "-d", extracted]);
    const originalHtml = await readFile(join(extracted, "dist", "index.html"), "utf8");
    expect(originalHtml).toContain("Pizza Marinara");
    expect(originalHtml).toContain('lang="es"');
    // Provision only Astro from the installed dependencies to keep the test offline.
    const require = createRequire(import.meta.resolve("@mos/website"));
    const astro = await realpath(join(require.resolve("astro"), "..", ".."));
    const manifest = JSON.parse(await readFile(join(extracted, "package.json"), "utf8"));
    const installed = JSON.parse(await readFile(join(astro, "package.json"), "utf8"));
    expect(manifest.dependencies.astro).toBe(installed.version);
    await mkdir(join(extracted, "node_modules"));
    await symlink(astro, join(extracted, "node_modules", "astro"), "junction");
    const model = join(extracted, "src", "data", "site.json");
    await writeFile(model, (await readFile(model, "utf8")).replace("Pizza Marinara", "Pizza editable"));
    await rm(join(extracted, "dist"), { recursive: true, force: true });
    execFileSync(process.execPath, [join(astro, "astro.js"), "build"], {
      cwd: extracted, env: { ...process.env, ASTRO_TELEMETRY_DISABLED: "1" }, timeout: 45_000,
    });
    const rebuilt = await readFile(join(extracted, "dist", "index.html"), "utf8");
    expect(rebuilt).toBe(originalHtml.replace("Pizza Marinara", "Pizza editable"));
    expect(await readFile(join(extracted, "dist", "media", "og-image.jpg"))).toEqual(
      await readFile(join(extracted, "public", "media", "og-image.jpg")),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 90_000);

test("cleans up a failed upload and an aborted build without returning a deliverable", async () => {
  const root = await mkdtemp(join(tmpdir(), "mos-site-failed-"));
  try {
    const { ws, job, deps } = await fixture(root);
    await expect(runJob(job, {
      ...deps, uploadWebsite: async () => { throw new Error("Upload fixture failed"); },
    })).rejects.toThrow("Upload fixture failed");
    expect(await readdir(ws.p("website"))).toEqual([]);

    const controller = new AbortController();
    const uploadWebsite = vi.fn(async () => {});
    await expect(runJob(job, {
      ...deps, signal: controller.signal, uploadWebsite,
      onProgress: () => controller.abort(),
    })).rejects.toHaveProperty("name", "AbortError");
    expect(uploadWebsite).not.toHaveBeenCalled();
    expect(await readdir(ws.p("website"))).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 60_000);
