import { mkdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { basename, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import sharp from "sharp";
import { MAX_VERSION_UPLOAD_BYTES, type Brand, type Business, type Calendar, type ContentItem, type Deliverable, type MediaAsset, type Preferences, type Revision } from "@mos/schemas";
import type { Workspace } from "@mos/workspace";
import type { BrandTheme, GenerateSiteOptions, SiteMediaItem } from "./types.ts";
import type { PreparedMediaBundle } from "./mapper.ts";
import { encodeWebsiteVideo, extractWebsitePoster } from "./video.ts";

export const DEFAULT_MAX_VIDEO_BYTES = 8_000_000;
const MAX_IMAGE_EDGE = 1600;
const MAX_IMAGE_BYTES = 1_000_000;
const MAX_IMAGE_SOURCE_BYTES = 32_000_000;
/** The largest final file a version can have: an uploaded video (or its conversion) may reach it. */
const MAX_VIDEO_SOURCE_BYTES = MAX_VERSION_UPLOAD_BYTES;
const MAX_GALLERY_ITEMS = 6;
const VIDEO_EXTS = new Set([".mp4", ".webm", ".mov", ".m4v"]);
const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".avif"]);

async function scopedFile(workspace: string, scope: string, path: string | undefined, maxBytes: number) {
  if (!path) return undefined;
  const candidate = resolve(workspace, path);
  const local = relative(scope, candidate);
  if (!local || isAbsolute(local) || local === ".." || local.startsWith(`..${sep}`)) return undefined;
  // A revision or brand path must not resolve through a symlink to another source.
  const actual = await realpath(candidate).catch(() => undefined);
  if (!actual || relative(candidate, actual)) return undefined;
  const file = await stat(actual).catch(() => undefined);
  return file?.isFile() && file.size <= maxBytes ? actual : undefined;
}

function deliverablePath(deliverable: Deliverable | undefined, revision: Revision, kind: "final" | "preview") {
  return deliverable?.revisionId === revision.id && deliverable.kind === kind && deliverable.qa?.passed !== false
    ? deliverable.path
    : undefined;
}

function boundedOption(value: number | undefined, fallback: number, max: number): number {
  return value !== undefined && Number.isSafeInteger(value) && value > 0 ? Math.min(value, max) : fallback;
}

const RESPONSIVE_WEBP_WIDTH = 480;

async function writeOptimizedImage(source: string, directory: string, stem: string, width: number, quality: number, logo = false) {
  const input = await readFile(source);
  const image = sharp(input, { limitInputPixels: 32_000_000 }).rotate().resize({
    width, height: width, fit: "inside", withoutEnlargement: true,
  });
  const { format, hasAlpha } = await image.metadata();
  if (!format || (!["jpeg", "png", "webp", "heif"].includes(format) && !(logo && format === "svg"))) {
    throw new Error("Formato de imagen incompatible con la web.");
  }
  const preserveAlpha = logo && Boolean(hasAlpha);
  const fallbackPipe = image.clone();
  if (preserveAlpha) fallbackPipe.png({ compressionLevel: 9, palette: true });
  else fallbackPipe.flatten({ background: "#f4e9d8" }).jpeg({ quality, mozjpeg: true, progressive: true });
  const { data, info } = await fallbackPipe.toBuffer({ resolveWithObject: true });
  if (data.length > MAX_IMAGE_BYTES) throw new Error("La imagen supera el límite para la web.");
  const name = `${stem}.${preserveAlpha ? "png" : "jpg"}`;
  await writeFile(join(directory, name), data);

  let webpSrc: string | undefined;
  let webpSrcSet: string | undefined;
  if (!logo && !preserveAlpha) {
    const webpQuality = Math.min(quality, 78);
    const webpData = await image.clone().flatten({ background: "#f4e9d8" }).webp({ quality: webpQuality, effort: 5 }).toBuffer();
    if (webpData.length <= MAX_IMAGE_BYTES) {
      const webpName = `${stem}.webp`;
      await writeFile(join(directory, webpName), webpData);
      webpSrc = `media/${webpName}`;
      const entries = [`${webpSrc} ${info.width}w`];
      if (info.width > RESPONSIVE_WEBP_WIDTH) {
        const small = await sharp(input, { limitInputPixels: 32_000_000 })
          .rotate()
          .resize({ width: RESPONSIVE_WEBP_WIDTH, fit: "inside", withoutEnlargement: true })
          .flatten({ background: "#f4e9d8" })
          .webp({ quality: webpQuality, effort: 5 })
          .toBuffer({ resolveWithObject: true });
        if (small.data.length <= MAX_IMAGE_BYTES && small.info.width < info.width) {
          const smallName = `${stem}-${RESPONSIVE_WEBP_WIDTH}.webp`;
          await writeFile(join(directory, smallName), small.data);
          entries.unshift(`media/${smallName} ${small.info.width}w`);
        }
      }
      webpSrcSet = entries.join(", ");
    }
  }

  return { imageSrc: `media/${name}`, webpSrc, webpSrcSet, width: info.width, height: info.height, hasTransparency: preserveAlpha };
}

function escapeXml(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

async function generateOgImage(directory: string, source: string | undefined, business: Business, theme: BrandTheme) {
  const path = join(directory, "og-image.jpg");
  if (source) {
    await sharp(join(directory, source))
      .resize(1200, 630, { fit: "cover", position: "attention" })
      .jpeg({ quality: 84, mozjpeg: true })
      .toFile(path);
  } else {
    const title = escapeXml(business.name.slice(0, 46));
    const subtitle = escapeXml((business.sector ?? business.offering ?? "").slice(0, 86));
    const location = escapeXml([business.location.city, business.location.country].filter(Boolean).join(" · ").slice(0, 64));
    const svg = `<svg width="1200" height="630" viewBox="0 0 1200 630" xmlns="http://www.w3.org/2000/svg">
  <rect width="1200" height="630" fill="${theme.colors.canvas}" />
  <rect width="1200" height="18" fill="${theme.colors.primary}" />
  <rect y="592" width="1200" height="38" fill="${theme.colors.darkBg}" />
  <rect x="76" y="88" width="1048" height="444" fill="${theme.colors.surface}" stroke="${theme.colors.border}" stroke-width="2" rx="12" />
  <rect x="128" y="156" width="76" height="6" fill="${theme.colors.primary}" />
  <text x="128" y="258" font-family="Georgia, serif" font-size="68" font-weight="700" fill="${theme.colors.ink}">${title}</text>
  <text x="128" y="334" font-family="sans-serif" font-size="30" fill="${theme.colors.muted}">${subtitle}</text>
  <text x="128" y="458" font-family="sans-serif" font-size="24" font-weight="600" fill="${theme.colors.primaryText}">${location}</text>
</svg>`;
    await sharp(Buffer.from(svg)).jpeg({ quality: 86, mozjpeg: true }).toFile(path);
  }
  return "media/og-image.jpg";
}

/** The version in use of each content, best candidate first. Newer versions and statuses do not count. */
export function selectContentsInUse(
  contents: ContentItem[],
  revisionsByContent: Record<string, Revision[]>,
): Array<{ content: ContentItem; revision: Revision }> {
  const picked: Array<{ content: ContentItem; revision: Revision }> = [];
  for (const content of contents) {
    if (!content.inUseRevisionId) continue;
    const revision = revisionsByContent[content.id]?.find(
      (candidate) => candidate.id === content.inUseRevisionId && candidate.contentId === content.id,
    );
    if (revision) picked.push({ content, revision });
  }
  const score = ({ content, revision }: (typeof picked)[number]) =>
    (content.kind === "reel" ? 100 : 50)
    + (revision.final ? 40 : 0)
    + (content.platforms.includes("website") ? 20 : 0)
    + (revision.posterPath ? 10 : 0);
  return picked.sort((a, b) => score(b) - score(a)
    || b.content.updatedAt.localeCompare(a.content.updatedAt)
    || a.content.id.localeCompare(b.content.id));
}

export interface PrepareMediaParams {
  ws: Workspace;
  business: Business;
  brand: Brand;
  theme: BrandTheme;
  calendar?: Calendar;
  contents: ContentItem[];
  revisionsByContent: Record<string, Revision[]>;
  /** Accepted for compatibility with callers of the previous media pipeline. */
  assets?: MediaAsset[];
  preferences?: Preferences;
  publicMediaDir: string;
  options?: GenerateSiteOptions;
  signal?: AbortSignal;
}

export async function prepareWebsiteMedia(params: PrepareMediaParams): Promise<PreparedMediaBundle> {
  const { ws, business, brand, theme, contents, revisionsByContent, publicMediaDir, options, signal, calendar } = params;
  const workspace = await realpath(ws.dir);
  const maxVideoBytes = boundedOption(options?.maxVideoSizeBytes, DEFAULT_MAX_VIDEO_BYTES, DEFAULT_MAX_VIDEO_BYTES);
  const maxImageWidth = boundedOption(options?.maxImageWidth, MAX_IMAGE_EDGE, MAX_IMAGE_EDGE);
  const imageQuality = boundedOption(options?.imageQuality, 82, 100);
  await mkdir(publicMediaDir, { recursive: true });
  const warnings: string[] = [];

  let logoSrc: string | undefined;
  let logoWidth: number | undefined;
  let logoHeight: number | undefined;
  const logo = await scopedFile(workspace, join(workspace, "brand"), brand.logoPath, MAX_IMAGE_BYTES);
  if (logo && (IMAGE_EXTS.has(extname(logo).toLowerCase()) || extname(logo).toLowerCase() === ".svg")) {
    try {
      const preparedLogo = await writeOptimizedImage(logo, publicMediaDir, "logo", 480, 88, true);
      logoSrc = preparedLogo.imageSrc;
      logoWidth = preparedLogo.width;
      logoHeight = preparedLogo.height;
    } catch {
      warnings.push("No se pudo preparar el logotipo. La web muestra el monograma del negocio.");
    }
  }

  const galleryItems: SiteMediaItem[] = [];
  const calendarByContent = new Map(calendar?.entries.map((entry) => [entry.contentId, entry.date]));
  let heroReel: SiteMediaItem | undefined;
  const inUse = selectContentsInUse(contents.filter((content) => content.businessId === business.id), revisionsByContent);
  for (const { content, revision } of inUse) {
    signal?.throwIfAborted();
    if (heroReel && galleryItems.length >= MAX_GALLERY_ITEMS) break;
    const revisionDirectory = resolve(workspace, relative(ws.dir, ws.revisionDir(content.campaignId, content.id, revision.number)));
    const stem = `content-${content.id}`;
    const common = {
      title: content.title,
      captionLang: business.languages.content,
      isPlaceholder: false,
      platform: content.platforms[0],
      scheduledFor: calendarByContent.get(content.id) ?? content.scheduledFor,
    };
    let reelPoster: string | undefined;
    if (!heroReel && content.kind === "reel") {
      const source = await scopedFile(workspace, revisionDirectory, deliverablePath(revision.final, revision, "final"), MAX_VIDEO_SOURCE_BYTES);
      if (source && VIDEO_EXTS.has(extname(source).toLowerCase())) {
        const videoName = `${stem}.mp4`;
        const posterName = `${stem}-poster.jpg`;
        const posterWebpName = `${stem}-poster.webp`;
        const videoPath = join(publicMediaDir, videoName);
        const posterPath = join(publicMediaDir, posterName);
        const posterWebpPath = join(publicMediaDir, posterWebpName);
        try {
          await encodeWebsiteVideo(source, videoPath, maxVideoBytes, signal);
          await extractWebsitePoster(videoPath, posterPath, signal);
          const rawPoster = await readFile(posterPath);
          const posterPipe = sharp(rawPoster, { limitInputPixels: 32_000_000 });
          const [{ data: jpgData, info }, webpData] = await Promise.all([
            posterPipe.clone().jpeg({ quality: 78, mozjpeg: true, progressive: true }).toBuffer({ resolveWithObject: true }),
            posterPipe.clone().webp({ quality: 76, effort: 5 }).toBuffer(),
          ]);
          await Promise.all([
            writeFile(posterPath, jpgData),
            writeFile(posterWebpPath, webpData),
          ]);
          heroReel = {
            ...common, id: content.id, kind: "reel", videoSrc: `media/${videoName}`,
            posterSrc: `media/${posterName}`, posterWebpSrc: `media/${posterWebpName}`,
            width: info.width, height: info.height,
            durationSec: revision.final?.durationSec, hasTransparency: false,
          };
          reelPoster = posterPath;
        } catch {
          await Promise.all([videoPath, posterPath, posterWebpPath].map((path) => rm(path, { force: true })));
          signal?.throwIfAborted();
          warnings.push(`No se pudo preparar el reel «${content.title}» para la web (${maxVideoBytes} bytes de límite).`);
        }
      } else {
        warnings.push(`El reel «${content.title}» no tiene en este equipo un vídeo en alta calidad apto para la portada.`);
      }
    }

    if (galleryItems.length >= MAX_GALLERY_ITEMS) continue;
    const validPreview = !revision.preview || Boolean(deliverablePath(revision.preview, revision, "preview"));
    const storyboard = validPreview ? revision.storyboardPaths.slice() : [];
    if (storyboard.length > 3 && revision.editPlan?.closingCard?.enabled) storyboard.pop();
    const localImage = async (path?: string) => {
      const source = await scopedFile(workspace, revisionDirectory, path, MAX_IMAGE_SOURCE_BYTES);
      return source && IMAGE_EXTS.has(extname(source).toLowerCase()) ? source : undefined;
    };
    const photo = content.kind === "reel" ? undefined
      : await localImage(deliverablePath(revision.final, revision, "final"))
        ?? await localImage(deliverablePath(revision.preview, revision, "preview"));
    const stills = (await Promise.all(storyboard.map(localImage))).filter((path) => path !== undefined);
    if (!stills.length && validPreview) {
      const poster = await localImage(revision.posterPath);
      if (poster) stills.push(poster);
    }
    const frames = [...new Set(photo ? [photo, ...stills] : stills)];
    if (!frames.length && reelPoster) frames.push(reelPoster);
    const count = Math.min(3, frames.length, MAX_GALLERY_ITEMS - galleryItems.length);
    for (let frame = 0; frame < count; frame++) {
      signal?.throwIfAborted();
      const source = frames[Math.round(frame * (frames.length - 1) / Math.max(1, count - 1))]!;
      try {
        const image = await writeOptimizedImage(source, publicMediaDir, `${stem}-still-${frame + 1}`, maxImageWidth, imageQuality);
        galleryItems.push({
          ...common, ...image, id: `${content.id}-${frame + 1}`, kind: content.kind === "reel" ? "frame" : "photo",
          caption: content.kind !== "reel" ? content.copy?.caption?.trim() : undefined,
        });
      } catch {
        warnings.push(`No se pudo preparar una imagen de «${content.title}».`);
      }
    }
  }

  const heroMedia = heroReel ?? galleryItems[0];
  const ogSource = heroMedia?.posterSrc ?? heroMedia?.imageSrc;
  const usingPlaceholders = !heroMedia;
  if (usingPlaceholders) warnings.push("No hay contenidos en uso con material disponible para la web. Se usa una portada de marca.");
  const ogImageSrc = await generateOgImage(publicMediaDir, ogSource ? basename(ogSource) : undefined, business, theme);
  return { logoSrc, logoWidth, logoHeight, ogImageSrc, heroMedia, galleryItems, usingPlaceholders, warnings };
}
