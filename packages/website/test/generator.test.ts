import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import { newId } from "@mos/schemas";
import { Workspace } from "@mos/workspace";
import { generateSite } from "../src/generator.ts";
import { previewSite } from "../src/preview.ts";

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe("generateSite & previewSite", () => {
  it("builds and serves a static site with the approved reel, storyboard and web video size guard", async () => {
    const root = await makeTempDir("mos-web-ws-");
    const outDir = await makeTempDir("mos-web-out-");

    const ws = await Workspace.create(
      {
        business: {
          slug: "trattoria-test",
          name: "Trattoria Sole",
          isExample: false,
          sector: "Restaurante italiano",
          offering: "Pasta fresca casera, tiramisú artesanal y cenas privadas",
          audience: "Parejas y familias del barrio",
          location: { address: "Calle Mayor 12", city: "Madrid", country: "España" },
          languages: { ui: "es", content: "es" },
          goals: ["Reservas de cenas entre semana"],
          channels: ["instagram", "website"],
          contact: {
            phone: "+34 611 222 333",
            hours: "Mar–Dom 13:00–23:30",
            website: "trattoriasole.example",
            social: { instagram: "@trattoriasole" },
          },
          pending: [],
        },
        brand: {
          tone: "Cercano y artesanal",
          colors: ["#B3261E", "#F4E9D8", "#2E2A24"],
          fonts: { heading: "Fraunces", body: "Nunito" },
          protagonists: [{ name: "Marco", role: "Chef", mustAppear: true }],
        },
      },
      root,
    );

    // Use a genuine silent H.265 test clip to verify the H.264 conversion.
    const cmp = await ws.createCampaign({ title: "Otoño", objective: "Cenas" });
    const cnt = await ws.createContent({
      campaignId: cmp.id,
      kind: "reel",
      title: "Pasta fresca al momento",
      platforms: ["instagram", "website"],
      copy: { caption: "Hecha a mano cada mañana.", hashtags: ["#pastafresca"] },
    });
    const { revision, dir: revDir } = await ws.createRevision(cnt.id, {});
    const posterAbs = join(revDir, "poster.jpg");
    await sharp({
      create: { width: 720, height: 1280, channels: 3, background: { r: 179, g: 38, b: 30 } },
    })
      .jpeg({ quality: 85 })
      .toFile(posterAbs);
    const videoAbs = join(revDir, "final.mp4");
    execFileSync(process.env.MOS_FFMPEG ?? "ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=180x320:r=24:d=2",
      "-c:v", "libx265", "-threads", "2", "-x265-params", "log-level=error:pools=2", videoAbs,
    ]);

    const relBase = `campaigns/${cmp.id}/contents/${cnt.id}/revisions/1`;
    await ws.updateRevision(cnt.id, revision.id, (r) => ({
      ...r,
      posterPath: `${relBase}/poster.jpg`,
      storyboardPaths: [`${relBase}/poster.jpg`],
      final: {
        id: newId("deliverable"),
        revisionId: revision.id,
        kind: "final",
        path: `${relBase}/final.mp4`,
        location: "local",
        mime: "video/mp4",
        width: 180,
        height: 320,
        durationSec: 2,
        sizeBytes: 1,
        sha256: "b".repeat(64),
        createdAt: new Date().toISOString(),
      },
    }));
    await ws.updateContent(cnt.id, (c) => ({
      ...c,
      status: "final_ready",
      approvedRevisionId: revision.id,
    }));

    // Build with a tiny maxVideoSizeBytes first to verify >cap warning
    const capped = await generateSite({
      workspaceDir: root,
      businessSlug: "trattoria-test",
      outDir,
      options: { maxVideoSizeBytes: 512, skipBuild: true },
    });
    expect(capped.warnings.some((w) => w.includes("512 bytes"))).toBe(true);
    expect(capped.site.hero.media?.videoSrc).toBeUndefined();
    expect(capped.site.hero.media?.imageSrc).toMatch(/^media\//);

    // Full build with the approved revision pinned even after a newer draft exists.
    const newer = await ws.createRevision(cnt.id, {});
    await ws.updateContent(cnt.id, (content) => ({ ...content, currentRevisionId: newer.revision.id }));
    const built = await generateSite({
      workspaceDir: root,
      businessSlug: "trattoria-test",
      outDir,
      options: { siteUrl: "https://trattoriasole.example" },
    });

    expect(built.pages).toContain("/");
    expect(built.sizeBytes).toBeGreaterThan(2000);
    expect(built.site.gallery.usingPlaceholders).toBe(false);
    expect(built.site.gallery.placeholderNotice).toBeUndefined();
    expect(built.site.gallery.items).toMatchObject([{ kind: "frame", imageSrc: expect.stringMatching(/^media\//) }]);
    const video = built.site.hero.media!;
    expect(video.videoSrc).toMatch(/^media\/.*\.mp4$/);
    expect(video.posterSrc).toMatch(/^media\/.*\.jpg$/);
    const webVideo = join(built.distDir, video.videoSrc!);
    const { size } = await stat(webVideo);
    expect(size).toBeLessThanOrEqual(8_000_000);
    const codec = execFileSync(process.env.MOS_FFPROBE ?? "ffprobe", [
      "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=codec_name", "-of", "csv=p=0", webVideo,
    ], { encoding: "utf8" });
    expect(codec.trim()).toBe("h264");

    const html = await readFile(join(built.distDir, "index.html"), "utf8");
    expect(html).toContain("Trattoria Sole");
    expect(html).toContain('type="application/ld+json"');
    expect(built.site.seo.jsonLd.image).toBe("https://trattoriasole.example/media/og-image.jpg");
    expect(html).toContain("https://fonts.googleapis.com/css2");
    expect(html).toContain("autoplay");
    expect(html).toContain("muted");
    expect(html).not.toContain("data-website-id"); // Umami absent without env var

    // Preview server smoke test (200 HTML, 206 Range video, 404 unknown)
    const server = await previewSite({ distDir: built.distDir, port: 0 });
    try {
      const homeRes = await fetch(server.url);
      expect(homeRes.status).toBe(200);
      expect(homeRes.headers.get("content-type")).toContain("text/html");

      const videoUrl = `${server.url}/${video.videoSrc}`;
      const rangeRes = await fetch(videoUrl, { headers: { Range: "bytes=0-127" } });
      expect(rangeRes.status).toBe(206);
      expect(rangeRes.headers.get("content-range")).toBe(`bytes 0-127/${size}`);

      const notFoundRes = await fetch(`${server.url}/non-existent-page`);
      expect(notFoundRes.status).toBe(404);
    } finally {
      await server.close();
    }
  }, 60_000);

  it("falls back to brand closing card and contact-sheet stills when no approved contents exist, and injects Umami when configured", async () => {
    const root = await makeTempDir("mos-web-placeholder-ws-");
    const outDir = await makeTempDir("mos-web-placeholder-out-");

    const ws = await Workspace.create(
      {
        business: {
          slug: "demo-bakery",
          name: "Obrador Demo",
          isExample: true,
          sector: "Panadería artesanal",
          offering: "Pan de masa madre y brioche",
          location: { city: "Valencia", country: "España" },
          languages: { ui: "es", content: "es" },
          goals: [],
          channels: ["website"],
          contact: { social: {} },
          pending: ["contact.hours"],
        },
        brand: {
          tone: "Artesanal",
          colors: ["#8B3A2B", "#F6EFE6", "#231F1D"],
          fonts: { heading: "Fraunces", body: "Nunito" },
        },
      },
      root,
    );

    // Put a contact-sheet still and a transparent closing card in the workspace
    await sharp({
      create: { width: 1200, height: 800, channels: 3, background: { r: 210, g: 165, b: 120 } },
    })
      .jpeg({ quality: 80 })
      .toFile(ws.p("inventory", "contact-sheets", "batch-01.jpg"));

    await sharp({
      create: { width: 540, height: 960, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .png()
      .toFile(ws.p("brand", "closing-card.png"));

    const built = await generateSite({
      workspaceDir: root,
      businessSlug: "demo-bakery",
      outDir,
      options: {
        umamiWebsiteId: "umami-test-id",
        umamiScriptUrl: "https://cloud.umami.is/script.js",
      },
    });

    expect(built.site.gallery.usingPlaceholders).toBe(true);
    expect(built.site.gallery.items.length).toBe(2);
    expect(built.warnings.some((w) => w.includes("No hay material aprobado"))).toBe(true);

    const html = await readFile(join(built.distDir, "index.html"), "utf8");
    expect(html).toContain("Datos de ejemplo");
    expect(html).toContain("Horario pendiente de confirmar");
    expect(html).toContain('data-website-id="umami-test-id"');
    expect(html).toContain('src="https://cloud.umami.is/script.js"');
  }, 60_000);
});
