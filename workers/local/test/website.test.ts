import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Job, WebsiteBuildResult, newId, websiteArchive } from "@mos/schemas";
import { Workspace } from "@mos/workspace";
import { expect, test, vi } from "vitest";
import { runJob } from "../src/index.ts";

test("builds the linked Astro workspace, applies settings and uploads only the dist ZIP", async () => {
  const root = await mkdtemp(join(tmpdir(), "mos-site-"));
  try {
    const ws = await Workspace.create({
      business: {
        slug: "studio", name: "Studio", isExample: true, location: {}, goals: [], channels: [],
        languages: { ui: "es", content: "it" }, contact: { social: {} }, pending: [],
      },
    }, root);
    const now = new Date().toISOString();
    const job = Job.parse({
      id: newId("job"), businessId: (await ws.business()).id, type: "build_website", status: "processing",
      input: { settings: { locale: "es", menu: [{ name: "Pizza Marinara", price: "12 €" }] } },
      attempts: 2, idempotencyKey: "website-test", createdAt: now, updatedAt: now,
    });
    const uploadWebsite = vi.fn(async () => {});
    const result = WebsiteBuildResult.parse(await runJob(job, {
      workspaceDir: ws.dir, getAsset: async () => { throw new Error("Unexpected original access"); }, uploadWebsite,
    }));
    expect(result.pages).toContain("/");
    expect(result.zipLocation).toBe("remote");
    const archive = ws.p(result.projectDir, websiteArchive(job.attempts));
    const bytes = await readFile(archive);
    expect(bytes.subarray(0, 4).toString("hex")).toBe("504b0304");
    expect(bytes.includes(Buffer.from("index.html"))).toBe(true);
    expect(bytes.includes(Buffer.from("src/data/site.json"))).toBe(false);
    expect(uploadWebsite).toHaveBeenCalledExactlyOnceWith(archive, bytes.length);
    expect(await readFile(ws.p(result.distDir, "index.html"), "utf8")).toContain("Pizza Marinara");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 60_000);
