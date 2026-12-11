import { copyFile, mkdir, readdir, stat } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import sharp from "sharp";
import type { Brand, Business, Calendar, ContentItem, MediaAsset, Preferences, Revision } from "@mos/schemas";
import type { Workspace } from "@mos/workspace";
import type { BrandTheme, GenerateSiteOptions, SiteMediaItem } from "./types.ts";
import type { PreparedMediaBundle } from "./mapper.ts";
import { SITE_COPY, resolveSiteLocale } from "./i18n.ts";

export const DEFAULT_MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB
export const DEFAULT_MAX_IMAGE_WIDTH = 1600;
export const DEFAULT_IMAGE_QUALITY = 82;

const APPROVED_STATUSES = new Set(["approved", "final_ready", "scheduled", "published"]);
const WEB_VIDEO_EXTS = new Set([".mp4", ".webm"]);
const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".avif"]);

async function fileExists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

function safeFileSlug(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64) || "media";
}

function resolveWorkspacePath(wsDir: string, relOrAbs: string | undefined): string | null {
  if (!relOrAbs) return null;
  const candidate = resolve(wsDir, relOrAbs);
  const root = resolve(wsDir);
  if (!candidate.startsWith(root)) return null;
  return candidate;
}

interface ProcessedImage {
  publicPath: string;
  width: number;
  height: number;
  hasTransparency: boolean;
}

async function copyOptimizedImage(params: {
  srcAbs: string;
  destDir: string;
  fileStem: string;
  maxWidth: number;
  quality: number;
  preserveAlpha?: boolean;
}): Promise<ProcessedImage> {
  const { srcAbs, destDir, fileStem, maxWidth, quality, preserveAlpha = false } = params;
  await mkdir(destDir, { recursive: true });
  const img = sharp(srcAbs).rotate();
  const meta = await img.metadata();
  const hasAlpha = Boolean(meta.hasAlpha);

  // Check whether PNG actually uses significant transparency (e.g. closing-card overlay)
  let hasTransparency = false;
  if (hasAlpha) {
    const stats = await sharp(srcAbs).stats();
    const alphaChannel = stats.channels[3];
    if (alphaChannel && alphaChannel.min < 245) {
      hasTransparency = true;
    }
  }

  if (preserveAlpha && hasTransparency) {
    const fileName = `${fileStem}.png`;
    const destAbs = join(destDir, fileName);
    const info = await img
      .resize({ width: maxWidth, withoutEnlargement: true })
      .png({ compressionLevel: 9, palette: true })
      .toFile(destAbs);
    return {
      publicPath: `/media/${fileName}`,
      width: info.width,
      height: info.height,
      hasTransparency: true,
    };
  }

  const fileName = `${fileStem}.jpg`;
  const destAbs = join(destDir, fileName);
  const info = await img
    .resize({ width: maxWidth, withoutEnlargement: true })
    .flatten({ background: { r: 244, g: 233, b: 216 } })
    .jpeg({ quality, mozjpeg: true, progressive: true })
    .toFile(destAbs);
  return {
    publicPath: `/media/${fileName}`,
    width: info.width,
    height: info.height,
    hasTransparency: false,
  };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

async function generateOgImage(params: {
  destDir: string;
  heroRasterAbs?: string;
  business: Business;
  theme: BrandTheme;
}): Promise<string> {
  const { destDir, heroRasterAbs, business, theme } = params;
  await mkdir(destDir, { recursive: true });
  const destAbs = join(destDir, "og-image.jpg");

  if (heroRasterAbs && (await fileExists(heroRasterAbs))) {
    try {
      await sharp(heroRasterAbs)
        .rotate()
        .resize(1200, 630, { fit: "cover", position: "attention" })
        .jpeg({ quality: 84, mozjpeg: true })
        .toFile(destAbs);
      return "/media/og-image.jpg";
    } catch {
      // Fall through to synthesized brand OG card
    }
  }

  const title = escapeXml(business.name.slice(0, 46));
  const subtitle = escapeXml((business.sector ?? business.offering ?? "").slice(0, 86));
  const loc = escapeXml(
    [business.location?.city, business.location?.country].filter(Boolean).join(" · ").slice(0, 64),
  );
  const svg = `<svg width="1200" height="630" viewBox="0 0 1200 630" xmlns="http://www.w3.org/2000/svg">
  <rect width="1200" height="630" fill="${theme.colors.canvas}" />
  <rect x="0" y="0" width="1200" height="18" fill="${theme.colors.primary}" />
  <rect x="0" y="592" width="1200" height="38" fill="${theme.colors.darkBg}" />
  <rect x="76" y="88" width="1048" height="444" fill="${theme.colors.surface}" stroke="${theme.colors.border}" stroke-width="2" rx="12" />
  <rect x="128" y="156" width="76" height="6" fill="${theme.colors.primary}" />
  <text x="128" y="258" font-family="Georgia, serif" font-size="68" font-weight="700" fill="${theme.colors.ink}">${title}</text>
  <text x="128" y="334" font-family="sans-serif" font-size="30" fill="${theme.colors.muted}">${subtitle}</text>
  <text x="128" y="458" font-family="sans-serif" font-size="24" font-weight="600" fill="${theme.colors.primaryText}">${loc}</text>
</svg>`;

  await sharp(Buffer.from(svg)).jpeg({ quality: 86, mozjpeg: true }).toFile(destAbs);
  return "/media/og-image.jpg";
}

export function selectApprovedContents(
  contents: ContentItem[],
  revisionsByContent: Record<string, Revision[]>,
): Array<{ content: ContentItem; revision: Revision }> {
  const picked: Array<{ content: ContentItem; revision: Revision }> = [];
  for (const content of contents) {
    const isApproved = APPROVED_STATUSES.has(content.status) || Boolean(content.approvedRevisionId);
    if (!isApproved) continue;
    const revs = revisionsByContent[content.id] ?? [];
    const target =
      (content.approvedRevisionId ? revs.find((r) => r.id === content.approvedRevisionId) : undefined)
      ?? (content.currentRevisionId ? revs.find((r) => r.id === content.currentRevisionId) : undefined)
      ?? revs.at(-1);
    if (target) picked.push({ content, revision: target });
  }
  return picked.sort((a, b) => {
    const score = (x: { content: ContentItem; revision: Revision }) =>
      (x.content.kind === "reel" ? 100 : 50)
      + (x.revision.final ? 40 : 0)
      + (x.content.platforms.includes("website") ? 20 : 0)
      + (x.revision.posterPath ? 10 : 0);
    return score(b) - score(a) || b.content.updatedAt.localeCompare(a.content.updatedAt);
  });
}

async function listImagesInDir(dir: string): Promise<string[]> {
  if (!(await fileExists(dir))) return [];
  const entries = await readdir(dir);
  return entries
    .filter((f) => IMAGE_EXTS.has(extname(f).toLowerCase()))
    .sort()
    .map((f) => join(dir, f));
}

export interface PrepareMediaParams {
  ws: Workspace;
  business: Business;
  brand: Brand;
  preferences: Preferences;
  theme: BrandTheme;
  contents: ContentItem[];
  revisionsByContent: Record<string, Revision[]>;
  assets: MediaAsset[];
  calendar?: Calendar;
  publicMediaDir: string;
  options?: GenerateSiteOptions;
}

export async function prepareWebsiteMedia(params: PrepareMediaParams): Promise<PreparedMediaBundle> {
  const {
    ws,
    business,
    brand,
    preferences,
    theme,
    contents,
    revisionsByContent,
    assets,
    calendar,
    publicMediaDir,
    options,
  } = params;

  const locale = resolveSiteLocale(business.languages, options?.locale);
  const copy = SITE_COPY[locale];
  const maxVideoBytes = options?.maxVideoSizeBytes ?? DEFAULT_MAX_VIDEO_BYTES;
  const maxImageWidth = options?.maxImageWidth ?? DEFAULT_MAX_IMAGE_WIDTH;
  const imageQuality = options?.imageQuality ?? DEFAULT_IMAGE_QUALITY;

  await mkdir(publicMediaDir, { recursive: true });
  const warnings: string[] = [];

  // 1. Brand logo (if present)
  let logoSrc: string | undefined;
  const logoAbs = resolveWorkspacePath(ws.dir, brand.logoPath);
  if (logoAbs && (await fileExists(logoAbs))) {
    const ext = extname(logoAbs).toLowerCase();
    if (ext === ".svg") {
      await copyFile(logoAbs, join(publicMediaDir, "logo.svg"));
      logoSrc = "/media/logo.svg";
    } else if (IMAGE_EXTS.has(ext)) {
      const processed = await copyOptimizedImage({
        srcAbs: logoAbs,
        destDir: publicMediaDir,
        fileStem: "logo",
        maxWidth: 480,
        quality: 88,
        preserveAlpha: true,
      });
      logoSrc = processed.publicPath;
    }
  }

  // 2. Approved contents (final MP4/JPG deliverables, posters, <= 50 MB guard)
  const calendarByContent = new Map(
    (calendar?.entries ?? []).map((e) => [e.contentId, e]),
  );
  const approved = selectApprovedContents(contents, revisionsByContent);
  const galleryItems: SiteMediaItem[] = [];
  let heroRasterCandidateAbs: string | undefined;

  for (const [idx, { content, revision }] of approved.entries()) {
    const deliverable = revision.final ?? revision.preview;
    if (!revision.final && revision.preview) {
      warnings.push(`Content "${content.title}" (${content.id}) uses preview deliverable because final is not ready yet.`);
    }

    const stem = `content-${idx + 1}-${safeFileSlug(content.id)}`;
    let videoSrc: string | undefined;
    let imageSrc: string | undefined;
    let posterSrc: string | undefined;
    let width: number | undefined = deliverable?.width;
    let height: number | undefined = deliverable?.height;
    let hasTransparency = false;

    const posterAbs =
      resolveWorkspacePath(ws.dir, revision.posterPath)
      ?? resolveWorkspacePath(ws.dir, revision.storyboardPaths[0]);

    if (posterAbs && (await fileExists(posterAbs))) {
      const proc = await copyOptimizedImage({
        srcAbs: posterAbs,
        destDir: publicMediaDir,
        fileStem: `${stem}-poster`,
        maxWidth: maxImageWidth,
        quality: imageQuality,
      });
      posterSrc = proc.publicPath;
      width = width ?? proc.width;
      height = height ?? proc.height;
      if (!heroRasterCandidateAbs) heroRasterCandidateAbs = posterAbs;
    }

    const delivAbs = resolveWorkspacePath(ws.dir, deliverable?.path);
    if (delivAbs && (await fileExists(delivAbs))) {
      const ext = extname(delivAbs).toLowerCase();
      const isVideo = deliverable?.mime?.startsWith("video/") || WEB_VIDEO_EXTS.has(ext) || ext === ".mov";
      if (isVideo) {
        if (!WEB_VIDEO_EXTS.has(ext)) {
          warnings.push(`Video "${content.title}" uses container ${ext} (not web MP4/WebM); using poster instead.`);
        } else {
          const st = await stat(delivAbs);
          if (st.size > maxVideoBytes) {
            const mb = (st.size / (1024 * 1024)).toFixed(1);
            const capMb = (maxVideoBytes / (1024 * 1024)).toFixed(0);
            warnings.push(`Video "${content.title}" skipped (${mb} MB exceeds ${capMb} MB limit); using poster image instead.`);
          } else {
            const fileName = `${stem}${ext}`;
            await copyFile(delivAbs, join(publicMediaDir, fileName));
            videoSrc = `/media/${fileName}`;
          }
        }
      } else if (IMAGE_EXTS.has(ext)) {
        const proc = await copyOptimizedImage({
          srcAbs: delivAbs,
          destDir: publicMediaDir,
          fileStem: stem,
          maxWidth: maxImageWidth,
          quality: imageQuality,
        });
        imageSrc = proc.publicPath;
        width = proc.width;
        height = proc.height;
        hasTransparency = proc.hasTransparency;
        if (!heroRasterCandidateAbs) heroRasterCandidateAbs = delivAbs;
      }
    }

    if (!videoSrc && !imageSrc && !posterSrc) {
      warnings.push(`Approved content "${content.title}" (${content.id}) has no local media file on disk; skipped.`);
      continue;
    }

    const cal = calendarByContent.get(content.id);
    const kind = videoSrc || content.kind === "reel" ? "reel" : "photo";
    galleryItems.push({
      id: content.id,
      kind,
      title: content.title,
      caption: content.copy?.caption?.trim() || content.concept?.trim() || undefined,
      captionLang: business.languages?.content,
      videoSrc,
      imageSrc: imageSrc ?? posterSrc,
      posterSrc: posterSrc ?? imageSrc,
      width,
      height,
      durationSec: deliverable?.durationSec,
      hasTransparency,
      isPlaceholder: false,
      platform: content.platforms[0],
      scheduledFor: cal?.date ?? content.scheduledFor,
    });
  }

  // 3. Fallback placeholders when there are no approved contents yet
  let usingPlaceholders = false;
  if (galleryItems.length === 0) {
    usingPlaceholders = true;
    warnings.push("No approved contents found in workspace; using workspace placeholders (brand closing card and/or inventory contact-sheet stills).");

    // 3a. Asset posters / enhanced / contact sheets referenced in assets.json or on disk
    const seenPaths = new Set<string>();
    const stillCandidates: Array<{ abs: string; label: string; title: string; kindTag: "poster" | "contact-sheet" }> = [];

    for (const asset of assets) {
      for (const [rel, kindTag] of [
        [asset.derived.enhancedPath, "poster"] as const,
        [asset.derived.posterPath, "poster"] as const,
        [asset.derived.contactSheetPath, "contact-sheet"] as const,
      ]) {
        const abs = resolveWorkspacePath(ws.dir, rel);
        if (abs && !seenPaths.has(abs) && (await fileExists(abs))) {
          seenPaths.add(abs);
          stillCandidates.push({
            abs,
            kindTag,
            label: kindTag === "contact-sheet" ? copy.galleryContactSheetLabel : copy.galleryPosterLabel,
            title: asset.analysis?.description?.slice(0, 72) || asset.fileName,
          });
        }
      }
    }

    // Also inspect workspace inventory/proxies and inventory/contact-sheets directly
    for (const [dir, kindTag] of [
      [ws.p("inventory", "proxies"), "poster"] as const,
      [ws.p("inventory", "contact-sheets"), "contact-sheet"] as const,
    ]) {
      for (const abs of await listImagesInDir(dir)) {
        if (!seenPaths.has(abs)) {
          seenPaths.add(abs);
          stillCandidates.push({
            abs,
            kindTag,
            label: kindTag === "contact-sheet" ? copy.galleryContactSheetLabel : copy.galleryPosterLabel,
            title: basename(abs, extname(abs)),
          });
        }
      }
    }

    for (const [idx, cand] of stillCandidates.slice(0, 6).entries()) {
      const proc = await copyOptimizedImage({
        srcAbs: cand.abs,
        destDir: publicMediaDir,
        fileStem: `placeholder-still-${idx + 1}`,
        maxWidth: maxImageWidth,
        quality: imageQuality,
      });
      if (!heroRasterCandidateAbs) heroRasterCandidateAbs = cand.abs;
      galleryItems.push({
        id: `placeholder-still-${idx + 1}`,
        kind: "placeholder",
        title: cand.title,
        imageSrc: proc.publicPath,
        width: proc.width,
        height: proc.height,
        hasTransparency: proc.hasTransparency,
        isPlaceholder: true,
        placeholderLabel: cand.label,
      });
    }

    // 3b. Brand closing card
    const closingRel = preferences.editing?.closingCard?.assetPath ?? "brand/closing-card.png";
    const closingAbs = resolveWorkspacePath(ws.dir, closingRel);
    if (closingAbs && IMAGE_EXTS.has(extname(closingAbs).toLowerCase()) && (await fileExists(closingAbs))) {
      const proc = await copyOptimizedImage({
        srcAbs: closingAbs,
        destDir: publicMediaDir,
        fileStem: "brand-closing-card",
        maxWidth: 1080,
        quality: 88,
        preserveAlpha: true,
      });
      galleryItems.push({
        id: "placeholder-closing-card",
        kind: "placeholder",
        title: business.name,
        caption: business.sector,
        imageSrc: proc.publicPath,
        width: proc.width,
        height: proc.height,
        hasTransparency: proc.hasTransparency,
        isPlaceholder: true,
        placeholderLabel: copy.galleryClosingCardLabel,
      });
    }
  }

  // 4. Select best Hero media item
  const heroMedia =
    galleryItems.find((m) => m.kind === "reel" && Boolean(m.videoSrc))
    ?? galleryItems.find((m) => !m.isPlaceholder)
    ?? galleryItems.find((m) => !m.hasTransparency)
    ?? galleryItems[0];

  // 5. Generate guaranteed 1200x630 Open Graph JPEG
  const ogImageSrc = await generateOgImage({
    destDir: publicMediaDir,
    heroRasterAbs: heroRasterCandidateAbs,
    business,
    theme,
  });

  return {
    logoSrc,
    ogImageSrc,
    heroMedia,
    galleryItems,
    usingPlaceholders,
    warnings,
  };
}
