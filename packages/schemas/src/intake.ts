import { z } from "zod";
import { Platform } from "./content.ts";
import { AssetId, CampaignId, DeviceId, JobId, Sha256, StyleReferenceId, BusinessStyleId } from "./ids.ts";
import { MediaAsset } from "./media.ts";

export const MAX_PATH_IMPORT_FILES = 500;
export const LocalFolderPath = z.string().trim().min(2).max(2048).refine(
  (value) => (/^[a-z]:[\\/]/i.test(value) || /^\/(?![\\/])/.test(value))
    && !/[\x00-\x1f\x7f]/.test(value)
    && !value.split(/[\\/]/).some((part) => part === ".." || part === "."),
  "Introduce una ruta absoluta a una carpeta del equipo.",
);

export const PathPreviewRequest = z.object({
  deviceId: DeviceId, path: LocalFolderPath, recursive: z.boolean().default(false), requestId: z.uuid(),
}).strict();
export const PathImportRequest = z.object({
  previewJobId: JobId, confirmed: z.literal(true),
  proxies: z.boolean().default(false), contactSheets: z.boolean().default(false),
}).strict();
export const PathIntakeJobInput = z.discriminatedUnion("phase", [
  PathPreviewRequest.extend({ phase: z.literal("preview") }),
  PathPreviewRequest.extend({
    phase: z.literal("import"), manifest: Sha256, proxies: z.boolean(), contactSheets: z.boolean(),
  }),
]);
export const PathPreviewResult = z.object({
  manifest: Sha256,
  files: z.array(z.object({
    name: z.string().min(1).max(2048), sizeBytes: z.number().int().nonnegative(),
    durationSec: z.number().nonnegative().optional(),
  })).max(MAX_PATH_IMPORT_FILES),
});
export const PathBatch = z.object({
  label: z.string().min(1).max(255), assetIds: z.array(AssetId).max(MAX_PATH_IMPORT_FILES),
  skipped: z.number().int().nonnegative(), warnings: z.number().int().nonnegative(),
});
export type PathBatch = z.infer<typeof PathBatch>;

export const PathWorkerImportResult = PathBatch.omit({ assetIds: true }).extend({
  assets: z.array(MediaAsset.omit({ originalPath: true, objectKey: true, derived: true, analysis: true, sourceDeviceId: true, remoteDerivatives: true }).extend({
    location: z.literal("local"),
    derivatives: z.object({
      "poster.jpg": z.number().int().positive().optional(),
      "contact-sheet.jpg": z.number().int().positive().optional(),
      "proxy.mp4": z.number().int().positive().optional(),
    }).optional(),
  })).min(1).max(MAX_PATH_IMPORT_FILES),
});

export const INTAKE_DERIVATIVES = {
  "poster.jpg": "image/jpeg", "contact-sheet.jpg": "image/jpeg", "proxy.mp4": "video/mp4",
} as const;
export type IntakeDerivative = keyof typeof INTAKE_DERIVATIVES;
export const BrowserBatchRequest = PathBatch.pick({ assetIds: true }).extend({
  assetIds: z.array(AssetId).min(1).max(MAX_PATH_IMPORT_FILES), requestId: z.uuid(),
}).strict();

export const CreatePieceRequest = z.object({
  requestId: z.uuid(), title: z.string().trim().min(1).max(120), objective: z.string().trim().min(1).max(1000),
  platform: Platform, campaignId: CampaignId, assetIds: z.array(AssetId).min(1).max(60),
  deviceId: DeviceId.optional(), styleReferenceId: StyleReferenceId.optional(), styleId: BusinessStyleId.optional(),
}).strict().refine((value) => !(value.styleId && value.styleReferenceId), { message: "Elige un estilo o una referencia." });
export type CreatePieceRequest = z.infer<typeof CreatePieceRequest>;
