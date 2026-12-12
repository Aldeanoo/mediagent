import { execFileSync } from "node:child_process";
import { appendFile, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_VERSION_UPLOAD_BYTES, newId } from "@mos/schemas";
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
  vi.unstubAllEnvs();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe("generateSite & previewSite", () => {
  it("builds and serves a static site with the reel in use, storyboard and web video size guard", async () => {
    const root = await makeTempDir("mos-web-ws-");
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
    const outDir = ws.p("website", "generated");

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
      status: "ready",
      inUseRevisionId: revision.id,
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

    // A newer version, even chosen and waiting for its HQ render, does not replace the one in use.
    const newer = await ws.createRevision(cnt.id, {});
    await ws.updateContent(cnt.id, (content) => ({ ...content, pendingUseRevisionId: newer.revision.id }));
    const built = await generateSite({
      workspaceDir: root,
      businessSlug: "trattoria-test",
      outDir,
      options: { siteUrl: "https://trattoriasole.example/ristorante?campaign=test#menu" },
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
    const ogUrl = "https://trattoriasole.example/ristorante/media/og-image.jpg";
    expect(built.site.seo.jsonLd.image).toBe(ogUrl);
    expect(html).toContain(`property="og:image" content="${ogUrl}"`);
    expect(html).toContain('property="og:image:width" content="1200"');
    expect(html).toContain('property="og:image:height" content="630"');
    expect(html).toContain('property="og:site_name" content="Trattoria Sole"');
    expect(html).toContain('name="twitter:image:alt"');
    expect(html).toContain('http-equiv="content-language" content="es"');
    expect(html).toContain('rel="canonical" href="https://trattoriasole.example/ristorante/"');
    expect(html).toContain('"@graph"');
    expect(html).toContain('"@type":"WebSite"');
    expect(html).toContain("<picture>");
    expect(html).toContain('type="image/webp"');
    expect(html).toContain("https://fonts.googleapis.com/css2");
    expect(html).toContain("autoplay");
    expect(html).toContain("muted");
    expect(html).not.toContain("data-website-id"); // Umami absent without env var

    const robots = await readFile(join(built.distDir, "robots.txt"), "utf8");
    expect(robots).toContain("User-agent: *");
    expect(robots).toContain("Sitemap: https://trattoriasole.example/ristorante/sitemap.xml");
    const sitemap = await readFile(join(built.distDir, "sitemap.xml"), "utf8");
    expect(sitemap).toContain("<loc>https://trattoriasole.example/ristorante/</loc>");
    const astroConfig = await readFile(join(built.projectDir, "astro.config.mjs"), "utf8");
    expect(astroConfig).toContain('site: "https://trattoriasole.example/ristorante/"');
    expect(video.posterWebpSrc).toMatch(/^media\/.*\.webp$/);
    await expect(stat(join(built.distDir, video.posterWebpSrc!))).resolves.toBeDefined();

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

  it("rebuilds with a neutral hero and OG without reading inventory or inheriting the private build environment", async () => {
    const root = await makeTempDir("mos-web-placeholder-ws-");
    const ws = await Workspace.create(
      {
        business: {
          slug: "real-bakery",
          name: "Obrador",
          isExample: false,
          sector: "Panadería artesanal",
          offering: "Pan de masa madre y brioche",
          location: { city: "Valencia", country: "España" },
          languages: { ui: "es", content: "it-IT" },
          goals: [],
          channels: ["website"],
          contact: { social: {} },
          pending: ["contact.hours"],
        },
        brand: {
          tone: "Artesanal",
          colors: ["#8B3A2B", "#F6EFE6", "#231F1D"],
          fonts: { heading: "Fraunces", body: "Nunito" },
          logoPath: "inventory/contact-sheets/private-contact-sheet.jpg",
        },
      },
      root,
    );

    const privateImage = await sharp({ create: { width: 18, height: 18, channels: 3, background: "red" } }).jpeg().toBuffer();
    await writeFile(ws.p("inventory", "contact-sheets", "private-contact-sheet.jpg"), privateImage);
    await writeFile(ws.p("inventory", "proxies", "private-poster.jpg"), privateImage);
    await writeFile(ws.p("brand", "closing-card.png"), privateImage);
    const campaign = await ws.createCampaign({ title: "Test", objective: "Test" });
    for (const kind of ["photo", "reel"] as const) {
      const content = await ws.createContent({ campaignId: campaign.id, kind, title: `Not in use ${kind}` });
      const { revision, dir } = await ws.createRevision(content.id, {});
      const poster = join(dir, "private-revision.jpg");
      await writeFile(poster, privateImage);
      await ws.updateRevision(content.id, revision.id, (value) => ({ ...value, posterPath: poster }));
      // A finished preview alone must not put the current version on the website.
      await ws.setContentStatus(content.id, "ready");
    }

    const invalid = await ws.createContent({ campaignId: campaign.id, kind: "photo", title: "Invalid media in use" });
    const { revision, dir } = await ws.createRevision(invalid.id, {});
    await symlink(ws.p("inventory", "contact-sheets"), join(dir, "linked"), "junction");
    await ws.updateRevision(invalid.id, revision.id, (value) => ({
      ...value,
      posterPath: join(dir, "linked", "private-contact-sheet.jpg"),
      storyboardPaths: [ws.p("inventory", "proxies", "private-poster.jpg")],
    }));
    await ws.updateContent(invalid.id, (value) => ({ ...value, inUseRevisionId: revision.id }));

    const failed = await ws.createContent({ campaignId: campaign.id, kind: "photo", title: "Failed QA" });
    const rejectedPreview = await ws.createRevision(failed.id, {});
    const qaPoster = join(rejectedPreview.dir, "poster.jpg");
    await writeFile(qaPoster, privateImage);
    const createdAt = new Date().toISOString();
    await ws.updateRevision(failed.id, rejectedPreview.revision.id, (value) => ({
      ...value,
      posterPath: qaPoster,
      storyboardPaths: [qaPoster],
      preview: {
        id: newId("deliverable"), revisionId: value.id, kind: "preview", location: "local", mime: "image/jpeg",
        path: qaPoster, width: 18, height: 18, sizeBytes: privateImage.length, sha256: "a".repeat(64), createdAt,
        qa: { passed: false, checks: [], at: createdAt },
      },
    }));
    await ws.updateContent(failed.id, (value) => ({ ...value, inUseRevisionId: rejectedPreview.revision.id }));

    const outDir = ws.p("website");
    await mkdir(join(outDir, "public"), { recursive: true });
    await mkdir(join(outDir, "dist"), { recursive: true });
    await writeFile(join(outDir, "public", "stale-private-photo.jpg"), privateImage);
    await writeFile(join(outDir, "dist", "stale-private-photo.jpg"), privateImage);
    await writeFile(join(outDir, "astro.config.mjs"), 'throw new Error("Old config must not run");');
    await writeFile(ws.p(".env"), "PUBLIC_TEST_ONLY_MARKER=workspace-environment-fixture");
    await writeFile(join(outDir, ".env"), "PUBLIC_TEST_ONLY_MARKER=project-environment-fixture");
    const preload = ws.p("private-preload.cjs");
    await writeFile(preload, 'throw new Error("Inherited NODE_OPTIONS must not run");');
    vi.stubEnv("NODE_OPTIONS", `--require "${preload}"`);
    vi.stubEnv("MOS_UMAMI_WEBSITE_ID", "operator-environment-fixture");

    const built = await generateSite({
      workspaceDir: root,
      businessSlug: "real-bakery",
      outDir,
    });

    expect(built.site.gallery.usingPlaceholders).toBe(true);
    expect(built.site.gallery.items).toEqual([]);
    expect(built.site.hero.media).toBeUndefined();
    expect(built.site.logoSrc).toBeUndefined();
    expect(built.warnings.some((w) => w.includes("No hay contenidos en uso"))).toBe(true);
    expect(await readdir(join(outDir, "public", "media"))).toEqual(["og-image.jpg"]);
    expect(await readdir(join(outDir, "dist", "media"))).toEqual(["og-image.jpg"]);
    expect(await readdir(join(outDir, "public"))).toEqual(["media"]);
    expect(await readdir(outDir)).not.toEqual(expect.arrayContaining([expect.stringMatching(/^\.website-/)]));
    const og = await sharp(join(built.distDir, "media", "og-image.jpg")).metadata();
    expect(og).toMatchObject({ width: 1200, height: 630 });

    const html = await readFile(join(built.distDir, "index.html"), "utf8");
    expect(html).toContain('lang="it"');
    expect(html).toContain("Orari da confermare");
    expect(html).not.toMatch(/<video|private-photo|Not in use|environment-fixture|data-website-id/);
    const robotsNoSite = await readFile(join(built.distDir, "robots.txt"), "utf8");
    expect(robotsNoSite).toContain("Allow: /");
    expect(robotsNoSite).not.toContain("Sitemap:");
    await expect(stat(join(built.distDir, "sitemap.xml"))).rejects.toHaveProperty("code", "ENOENT");
    await expect(stat(join(built.distDir, "stale-private-photo.jpg"))).rejects.toHaveProperty("code", "ENOENT");
    await expect(generateSite({ workspaceDir: root, businessSlug: ws.slug, outDir: ws.p("inventory") }))
      .rejects.toThrow("La salida debe estar");
  }, 60_000);

  it("injects the deferred Umami script when enabled (Cloud & self-hosted) and omits it when disabled without breaking JSON-LD", async () => {
    const root = await makeTempDir("mos-web-umami-ws-");
    const ws = await Workspace.create(
      {
        business: {
          slug: "umami-pizzeria",
          name: "Pizzeria Umami",
          isExample: false,
          sector: "Pizzería artesanal",
          offering: "Pizza napolitana y focaccia",
          location: { city: "Bilbao", country: "España" },
          languages: { ui: "es", content: "es" },
          goals: [],
          channels: ["website"],
          contact: { social: {} },
          socialLinks: {
            instagram: "@pizzeriaumami",
            website: "https://pizzeriaumami.example",
          },
          pending: [],
        },
        brand: {
          tone: "Artesanal",
          colors: ["#B83823", "#F7F3EC", "#1C1917"],
          fonts: { heading: "Fraunces", body: "Nunito" },
        },
      },
      root,
    );

    const cloudId = "11111111-1111-4111-8111-111111111111";
    const cloudBuilt = await generateSite({
      workspaceDir: root,
      businessSlug: "umami-pizzeria",
      outDir: ws.p("website", "cloud"),
      options: {
        websiteSettings: {
          siteUrl: "https://pizzeriaumami.example",
          umami: { enabled: true, mode: "cloud", websiteId: cloudId },
        },
      },
    });
    const cloudHtml = await readFile(join(cloudBuilt.distDir, "index.html"), "utf8");
    expect(cloudHtml).toContain('type="application/ld+json"');
    expect(cloudHtml).toContain('"@graph"');
    expect(cloudHtml).toContain("https://instagram.com/pizzeriaumami");
    expect(cloudHtml).toContain('src="https://cloud.umami.is/script.js"');
    expect(cloudHtml).toContain(`data-website-id="${cloudId}"`);
    expect(cloudHtml).toMatch(/<script[^>]*defer[^>]*data-website-id="11111111-1111-4111-8111-111111111111"/);

    const selfId = "22222222-2222-4222-8222-222222222222";
    const selfBuilt = await generateSite({
      workspaceDir: root,
      businessSlug: "umami-pizzeria",
      outDir: ws.p("website", "self"),
      options: {
        websiteSettings: {
          siteUrl: "https://pizzeriaumami.example",
          umami: {
            enabled: true,
            mode: "self_hosted",
            websiteId: selfId,
            apiBaseUrl: "https://stats.pizzeriaumami.example/api",
          },
        },
      },
    });
    const selfHtml = await readFile(join(selfBuilt.distDir, "index.html"), "utf8");
    expect(selfHtml).toContain('src="https://stats.pizzeriaumami.example/script.js"');
    expect(selfHtml).toContain(`data-website-id="${selfId}"`);

    const disabledBuilt = await generateSite({
      workspaceDir: root,
      businessSlug: "umami-pizzeria",
      outDir: ws.p("website", "disabled"),
      options: {
        websiteSettings: {
          siteUrl: "https://pizzeriaumami.example",
          umami: { enabled: false, mode: "cloud", websiteId: cloudId },
        },
      },
    });
    const disabledHtml = await readFile(join(disabledBuilt.distDir, "index.html"), "utf8");
    expect(disabledHtml).toContain('type="application/ld+json"');
    expect(disabledHtml).not.toContain("data-website-id");
    expect(disabledHtml).not.toContain("cloud.umami.is/script.js");
  }, 120_000);
  it("puts a final file as large as an uploaded version may be on the website", async () => {
    const root = await makeTempDir("mos-web-large-ws-");
    const ws = await Workspace.create(
      {
        business: {
          slug: "large-reel", name: "Forno", isExample: false, sector: "Pizzería", offering: "Pizza",
          location: { city: "Madrid", country: "España" }, languages: { ui: "es", content: "es" },
          goals: [], channels: ["website"], contact: { social: {} }, pending: [],
        },
        brand: { tone: "Cercano", colors: ["#B3261E", "#F4E9D8", "#2E2A24"], fonts: { heading: "Fraunces", body: "Nunito" } },
      },
      root,
    );
    const campaign = await ws.createCampaign({ title: "Otoño", objective: "Cenas" });
    const content = await ws.createContent({ campaignId: campaign.id, kind: "reel", title: "Subida grande", platforms: ["website"] });
    const { revision, dir } = await ws.createRevision(content.id, {});
    const videoAbs = join(dir, "final.mp4");
    execFileSync(process.env.MOS_FFMPEG ?? "ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=180x320:r=24:d=2",
      "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-movflags", "+faststart", videoAbs,
    ]);
    // A trailing MP4 `free` box pads the file to the version upload limit without changing its frames.
    const { size } = await stat(videoAbs);
    const padding = MAX_VERSION_UPLOAD_BYTES - size;
    const header = Buffer.alloc(8);
    header.writeUInt32BE(padding);
    header.write("free", 4, "latin1");
    await appendFile(videoAbs, header);
    await truncate(videoAbs, MAX_VERSION_UPLOAD_BYTES);
    const relBase = `campaigns/${campaign.id}/contents/${content.id}/revisions/1`;
    await ws.updateRevision(content.id, revision.id, (value) => ({
      ...value,
      final: {
        id: newId("deliverable"), revisionId: revision.id, kind: "final", path: `${relBase}/final.mp4`, location: "local",
        mime: "video/mp4", width: 180, height: 320, durationSec: 2, sizeBytes: MAX_VERSION_UPLOAD_BYTES,
        sha256: "b".repeat(64), createdAt: new Date().toISOString(),
      },
    }));
    await ws.updateContent(content.id, (value) => ({ ...value, status: "ready", inUseRevisionId: revision.id }));

    const built = await generateSite({ workspaceDir: root, businessSlug: "large-reel", outDir: ws.p("website", "generated"), options: { skipBuild: true } });
    expect(built.warnings.filter((warning) => warning.includes("Subida grande"))).toEqual([]);
    expect(built.site.hero.media?.videoSrc).toMatch(/^media\/.*\.mp4$/);
  }, 60_000);
});
