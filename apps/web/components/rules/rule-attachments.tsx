"use client";

import * as React from "react";
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Save,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  MAX_RULE_ATTACHMENT_BYTES,
  type RuleAttachment,
  type RuleAttachmentKind,
  type StyleRule,
} from "@mos/schemas";
import { ToneBadge, type SemanticTone } from "@/components/studio/ui-primitives";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { api, ApiClientError } from "@/lib/api";
import { cn, formatBytes } from "@/lib/utils";

const ACCEPT_ATTR =
  "image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif";

const EXT_TO_MIME: Record<string, RuleAttachment["mime"]> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
};

export const ATTACHMENT_KIND_META: Record<
  RuleAttachmentKind,
  { label: string; tone: SemanticTone; helper: string }
> = {
  do: {
    label: "Así sí",
    tone: "success",
    helper: "Ejemplo visual que el agente debe imitar",
  },
  dont: {
    label: "Así no",
    tone: "destructive",
    helper: "Encuadre o estilo que el agente debe evitar",
  },
  reference: {
    label: "Referencia",
    tone: "neutral",
    helper: "Referencia general de tono, luz o composición",
  },
};

export interface ValidatedAttachmentFile {
  file: File;
  mime: RuleAttachment["mime"];
  width?: number;
  height?: number;
  previewDataUrl: string;
}

export function resolveAttachmentMime(file: File): RuleAttachment["mime"] | null {
  const lowerType = file.type.toLowerCase();
  if (
    lowerType === "image/jpeg" ||
    lowerType === "image/png" ||
    lowerType === "image/webp" ||
    lowerType === "image/heic" ||
    lowerType === "image/heif"
  ) {
    return lowerType;
  }
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXT_TO_MIME[ext] ?? null;
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("No se pudo leer el archivo de imagen."));
    reader.readAsDataURL(file);
  });
}

async function measureAndCreatePreview(
  file: File,
  mime: RuleAttachment["mime"]
): Promise<{ width?: number; height?: number; previewDataUrl: string }> {
  const rawUrl = await readAsDataUrl(file);
  if (mime === "image/heic" || mime === "image/heif") {
    return { previewDataUrl: rawUrl };
  }
  return new Promise((resolve) => {
    const img = new window.Image();
    img.onload = () => {
      const width = img.naturalWidth || undefined;
      const height = img.naturalHeight || undefined;
      // Keep mock localStorage lean by capping preview canvas at 960px on the longest edge.
      if (width && height && Math.max(width, height) > 960) {
        const scale = 960 / Math.max(width, height);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const outMime = mime === "image/png" ? "image/png" : "image/webp";
          resolve({ width, height, previewDataUrl: canvas.toDataURL(outMime, 0.85) });
          return;
        }
      }
      resolve({ width, height, previewDataUrl: rawUrl });
    };
    img.onerror = () => resolve({ previewDataUrl: rawUrl });
    img.src = rawUrl;
  });
}

export async function validateImageFile(file: File): Promise<ValidatedAttachmentFile> {
  if (file.size <= 0) {
    throw new Error("El archivo seleccionado está vacío.");
  }
  if (file.size > MAX_RULE_ATTACHMENT_BYTES) {
    throw new Error(
      `«${file.name}» pesa ${formatBytes(file.size)} y supera el máximo de 10\u00A0MB.`
    );
  }
  const mime = resolveAttachmentMime(file);
  if (!mime) {
    throw new Error(
      `«${file.name}» no es un formato admitido. Usa imágenes JPG, PNG, WebP o HEIC.`
    );
  }
  const { width, height, previewDataUrl } = await measureAndCreatePreview(file, mime);
  return { file, mime, width, height, previewDataUrl };
}

export async function uploadValidatedAttachment(
  businessId: string,
  ruleId: string,
  validated: ValidatedAttachmentFile,
  opts: { kind: RuleAttachmentKind; caption?: string; isMock: boolean }
): Promise<RuleAttachment> {
  if (opts.isMock) {
    return api.addMockRuleAttachment(businessId, ruleId, {
      kind: opts.kind,
      caption: opts.caption,
      mime: validated.mime,
      width: validated.width,
      height: validated.height,
      sizeBytes: validated.file.size,
      previewUrl: validated.previewDataUrl,
    });
  }

  const fileName = validated.file.name || `referencia.${validated.mime.split("/")[1] ?? "png"}`;
  const ticket = await api.requestRuleAttachmentUpload(businessId, ruleId, {
    fileName,
    sizeBytes: validated.file.size,
    mime: validated.mime,
    kind: opts.kind,
    caption: opts.caption?.trim() || undefined,
    width: validated.width,
    height: validated.height,
  });

  const putRes = await fetch(ticket.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": validated.mime },
    body: validated.file,
  });
  if (!putRes.ok) {
    throw new Error(`No se pudo subir la imagen al almacenamiento (HTTP ${putRes.status}).`);
  }

  return api.completeRuleAttachmentUpload(businessId, ruleId, {
    objectKey: ticket.objectKey,
    kind: opts.kind,
    caption: opts.caption?.trim() || undefined,
    width: validated.width,
    height: validated.height,
  });
}

export interface StagedAttachment {
  tempId: string;
  validated: ValidatedAttachmentFile;
  kind: RuleAttachmentKind;
  caption: string;
}

/**
 * Compact dropzone / paste / file-picker control used both when creating a new rule
 * and when attaching images to an existing rule.
 */
export function RuleAttachmentDropzone({
  kind,
  onKindChange,
  caption,
  onCaptionChange,
  onFilesSelected,
  busy = false,
  error,
  compact = false,
  inputId,
}: {
  kind: RuleAttachmentKind;
  onKindChange: (next: RuleAttachmentKind) => void;
  caption?: string;
  onCaptionChange?: (next: string) => void;
  onFilesSelected: (files: File[]) => void;
  busy?: boolean;
  error?: string | null;
  compact?: boolean;
  inputId: string;
}) {
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = React.useState(false);

  const handleFiles = (fileList: FileList | File[] | null) => {
    if (!fileList) return;
    const arr = Array.from(fileList);
    if (arr.length > 0) onFilesSelected(arr);
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const imageFiles: File[] = [];
    for (const item of Array.from(e.clipboardData.items)) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const f = item.getAsFile();
        if (f) imageFiles.push(f);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      onFilesSelected(imageFiles);
    }
  };

  return (
    <div
      onPaste={handlePaste}
      className={cn(
        "flex flex-col gap-3 rounded-lg border border-border bg-muted/35 p-3",
        compact && "p-2.5 gap-2.5"
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-foreground">Tipo de referencia:</span>
          <ToggleGroup
            type="single"
            value={kind}
            onValueChange={(val) => {
              if (val) onKindChange(val as RuleAttachmentKind);
            }}
            variant="outline"
            size="sm"
            aria-label="Clasificación de la imagen adjunta"
          >
            <ToggleGroupItem value="do" className="h-7 px-2.5 text-xs">
              Así sí
            </ToggleGroupItem>
            <ToggleGroupItem value="dont" className="h-7 px-2.5 text-xs">
              Así no
            </ToggleGroupItem>
            <ToggleGroupItem value="reference" className="h-7 px-2.5 text-xs">
              Referencia
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
        <span className="text-[11px] text-muted-foreground">
          {ATTACHMENT_KIND_META[kind].helper}
        </span>
      </div>

      {onCaptionChange !== undefined ? (
        <div className="flex flex-col gap-1">
          <Label htmlFor={`${inputId}-caption`} className="text-xs text-muted-foreground">
            Pie de foto opcional
          </Label>
          <Input
            id={`${inputId}-caption`}
            name="attachmentCaption"
            autoComplete="off"
            value={caption ?? ""}
            onChange={(e) => onCaptionChange(e.target.value)}
            placeholder="Ej. Así sí: plano limpio de la pala entrando al horno…"
            disabled={busy}
            className="h-8 bg-background text-xs"
            maxLength={300}
          />
        </div>
      ) : null}

      <div
        role="region"
        aria-label="Zona para arrastrar, pegar o seleccionar imágenes"
        tabIndex={0}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        className={cn(
          "flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 rounded-md border border-dashed px-3.5 py-3 text-xs transition-[background-color,border-color] duration-150 ease-[var(--ease-out)] outline-none focus-visible:ring-2 focus-visible:ring-ring",
          dragging
            ? "border-primary bg-primary-soft/60 text-foreground"
            : "border-input bg-background text-muted-foreground hover:border-foreground/30"
        )}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {busy ? (
            <Spinner className="size-4 shrink-0 text-primary" />
          ) : (
            <Upload aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          )}
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="font-medium text-foreground">
              {busy
                ? "Subiendo imagen…"
                : dragging
                  ? "Suelta las imágenes aquí"
                  : "Arrastra imágenes, pega con Ctrl+V o elige un archivo"}
            </span>
            <span className="text-[11px] text-muted-foreground">
              JPG, PNG, WebP o HEIC · Máximo 10&nbsp;MB por imagen
            </span>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
          className="h-8 shrink-0 self-start sm:self-center"
        >
          <ImagePlus aria-hidden="true" data-icon="inline-start" />
          Seleccionar archivo
        </Button>
        <input
          ref={fileInputRef}
          id={inputId}
          type="file"
          accept={ACCEPT_ATTR}
          multiple
          className="sr-only"
          aria-label="Seleccionar imagen para adjuntar a la regla"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {error ? (
        <Alert variant="destructive" className="border-destructive/30 bg-destructive-soft py-2">
          <AlertCircle aria-hidden="true" />
          <AlertDescription className="text-xs text-destructive">{error}</AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}

/**
 * Thumbnail strip + inline uploader + expanded lightbox Dialog for a persisted StyleRule.
 */
export function RuleAttachmentsPanel({
  businessId,
  rule,
  preferencesVersion,
  isMock,
  onMutated,
}: {
  businessId: string;
  rule: StyleRule;
  preferencesVersion: number;
  isMock: boolean;
  onMutated: () => Promise<void>;
}) {
  const attachments = React.useMemo(() => rule.attachments ?? [], [rule.attachments]);
  const [urls, setUrls] = React.useState<Record<string, string>>({});
  const [uploaderOpen, setUploaderOpen] = React.useState(false);
  const [uploadKind, setUploadKind] = React.useState<RuleAttachmentKind>("do");
  const [uploadCaption, setUploadCaption] = React.useState("");
  const [uploading, setUploading] = React.useState(false);
  const [uploadError, setUploadError] = React.useState<string | null>(null);

  // Lightbox viewer state
  const [viewerIndex, setViewerIndex] = React.useState<number | null>(null);
  const [editKind, setEditKind] = React.useState<RuleAttachmentKind>("reference");
  const [editCaption, setEditCaption] = React.useState("");
  const [savingMeta, setSavingMeta] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);

  const activeAttachment = viewerIndex !== null ? attachments[viewerIndex] ?? null : null;

  // Resolve thumbnail URLs (demo/data or signed remote URL)
  React.useEffect(() => {
    let cancelled = false;
    for (const att of attachments) {
      if (urls[att.id]) continue;
      if (att.localPath?.startsWith("/demo/")) {
        setUrls((prev) => ({ ...prev, [att.id]: att.localPath! }));
        continue;
      }
      void api
        .ruleAttachmentUrl(businessId, rule.id, att.id)
        .then((res) => {
          if (cancelled) return;
          if ("url" in res && res.url) {
            setUrls((prev) => ({ ...prev, [att.id]: res.url }));
          }
        })
        .catch(() => {
          // Leave unmapped; fallback shows filename/icon.
        });
    }
    return () => {
      cancelled = true;
    };
  }, [attachments, businessId, rule.id, urls]);

  // Sync viewer edit fields when active attachment changes
  React.useEffect(() => {
    if (!activeAttachment) return;
    setEditKind(activeAttachment.kind);
    setEditCaption(activeAttachment.caption ?? "");
    setConfirmDelete(false);
  }, [activeAttachment]);

  const handleUploadFiles = async (files: File[]) => {
    setUploadError(null);
    setUploading(true);
    let uploadedCount = 0;
    try {
      for (const file of files) {
        const validated = await validateImageFile(file);
        const created = await uploadValidatedAttachment(businessId, rule.id, validated, {
          kind: uploadKind,
          caption: uploadCaption,
          isMock,
        });
        setUrls((prev) => ({ ...prev, [created.id]: validated.previewDataUrl }));
        uploadedCount++;
      }
      if (uploadedCount > 0) {
        setUploadCaption("");
        toast.success(
          uploadedCount === 1
            ? "Imagen adjuntada a la regla"
            : `${uploadedCount} imágenes adjuntadas a la regla`
        );
        await onMutated();
      }
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : "No se pudo adjuntar la imagen."
      );
      if (err instanceof ApiClientError && err.isVersionConflict) {
        await onMutated();
      }
    } finally {
      setUploading(false);
    }
  };

  const handleSaveMeta = async () => {
    if (!activeAttachment) return;
    setSavingMeta(true);
    try {
      await api.updateRuleAttachment(businessId, rule.id, activeAttachment.id, {
        kind: editKind,
        caption: editCaption,
        expectedVersion: preferencesVersion,
      });
      toast.success("Referencia actualizada");
      await onMutated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo actualizar el pie de foto.");
      if (err instanceof ApiClientError && err.isVersionConflict) await onMutated();
    } finally {
      setSavingMeta(false);
    }
  };

  const handleDelete = async () => {
    if (!activeAttachment) return;
    setDeleting(true);
    try {
      await api.deleteRuleAttachment(businessId, rule.id, activeAttachment.id, preferencesVersion);
      toast.success("Imagen eliminada de la regla");
      setViewerIndex(null);
      setConfirmDelete(false);
      await onMutated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo eliminar la imagen.");
      if (err instanceof ApiClientError && err.isVersionConflict) await onMutated();
    } finally {
      setDeleting(false);
    }
  };

  const metaDirty =
    activeAttachment !== null &&
    (editKind !== activeAttachment.kind || editCaption.trim() !== (activeAttachment.caption ?? ""));

  return (
    <div className="flex flex-col gap-2.5 pt-1">
      <div className="flex flex-wrap items-center gap-2">
        {attachments.map((att, idx) => {
          const meta = ATTACHMENT_KIND_META[att.kind];
          const src = urls[att.id];
          return (
            <button
              key={att.id}
              type="button"
              onClick={() => setViewerIndex(idx)}
              className="group relative flex w-28 flex-col overflow-hidden rounded-lg border border-border bg-card text-left transition-[border-color,transform] duration-150 ease-[var(--ease-out)] hover:border-foreground/30 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer sm:w-32"
            >
              {/* Name = hidden prefix + visible badge and caption (label-in-name). */}
              <span className="sr-only">Ver imagen ampliada:</span>
              <div className="relative aspect-[4/3] w-full overflow-hidden bg-muted">
                {src ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={src}
                    alt=""
                    width={att.width ?? 160}
                    height={att.height ?? 120}
                    loading="lazy"
                    className="size-full object-cover transition-transform duration-200 ease-[var(--ease-out)] group-hover:scale-[1.03]"
                  />
                ) : (
                  <div className="flex size-full items-center justify-center text-[11px] font-mono text-muted-foreground">
                    {att.mime.replace("image/", "").toUpperCase()}
                  </div>
                )}
                <span className="absolute left-1.5 top-1.5">
                  <ToneBadge tone={meta.tone} className="px-1.5 py-0 text-[10px] shadow-xs">
                    {meta.label}
                  </ToneBadge>
                </span>
              </div>
              {att.caption ? (
                <span className="truncate px-2 py-1 text-[11px] text-muted-foreground">
                  {att.caption}
                </span>
              ) : null}
            </button>
          );
        })}

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setUploaderOpen((prev) => !prev)}
          aria-expanded={uploaderOpen}
          className="h-8 text-xs text-muted-foreground hover:text-foreground"
        >
          <ImagePlus aria-hidden="true" data-icon="inline-start" />
          {uploaderOpen ? "Cerrar subida" : "Adjuntar imagen"}
        </Button>
      </div>

      {uploaderOpen ? (
        <RuleAttachmentDropzone
          inputId={`rule-upload-${rule.id}`}
          kind={uploadKind}
          onKindChange={setUploadKind}
          caption={uploadCaption}
          onCaptionChange={setUploadCaption}
          onFilesSelected={(files) => void handleUploadFiles(files)}
          busy={uploading}
          error={uploadError}
          compact
        />
      ) : null}

      {/* Expanded Lightbox Viewer Dialog */}
      <Dialog
        open={activeAttachment !== null}
        onOpenChange={(open) => {
          if (!open) {
            setViewerIndex(null);
            setConfirmDelete(false);
          }
        }}
      >
        <DialogContent className="sm:max-w-2xl overscroll-contain">
          {activeAttachment ? (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2 pr-6">
                  <ToneBadge tone={ATTACHMENT_KIND_META[activeAttachment.kind].tone}>
                    {ATTACHMENT_KIND_META[activeAttachment.kind].label}
                  </ToneBadge>
                  <DialogTitle className="font-sans text-base font-semibold">
                    Referencia visual de la regla
                  </DialogTitle>
                </div>
                <DialogDescription className="text-xs leading-relaxed">
                  {rule.text}
                </DialogDescription>
              </DialogHeader>

              <div className="relative overflow-hidden rounded-lg border border-border bg-muted/50 flex items-center justify-center min-h-48">
                {urls[activeAttachment.id] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={urls[activeAttachment.id]}
                    alt={activeAttachment.caption ?? "Imagen de referencia ampliada"}
                    width={activeAttachment.width ?? 720}
                    height={activeAttachment.height ?? 960}
                    className="max-h-[48dvh] w-auto max-w-full object-contain"
                  />
                ) : (
                  <p className="py-12 text-xs text-muted-foreground">
                    Vista previa no disponible en este navegador ({activeAttachment.mime}).
                  </p>
                )}

                {attachments.length > 1 && viewerIndex !== null ? (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Imagen anterior"
                      onClick={() =>
                        setViewerIndex((viewerIndex - 1 + attachments.length) % attachments.length)
                      }
                      className="absolute left-2 top-1/2 -translate-y-1/2 size-8 bg-background/90"
                    >
                      <ChevronLeft aria-hidden="true" className="size-4" />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label="Imagen siguiente"
                      onClick={() => setViewerIndex((viewerIndex + 1) % attachments.length)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 size-8 bg-background/90"
                    >
                      <ChevronRight aria-hidden="true" className="size-4" />
                    </Button>
                  </>
                ) : null}
              </div>

              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <ToggleGroup
                    type="single"
                    value={editKind}
                    onValueChange={(val) => {
                      if (val) setEditKind(val as RuleAttachmentKind);
                    }}
                    variant="outline"
                    size="sm"
                    aria-label="Cambiar clasificación de la imagen"
                  >
                    <ToggleGroupItem value="do" className="h-7 px-2.5 text-xs">
                      Así sí
                    </ToggleGroupItem>
                    <ToggleGroupItem value="dont" className="h-7 px-2.5 text-xs">
                      Así no
                    </ToggleGroupItem>
                    <ToggleGroupItem value="reference" className="h-7 px-2.5 text-xs">
                      Referencia
                    </ToggleGroupItem>
                  </ToggleGroup>

                  <div className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
                    {activeAttachment.width && activeAttachment.height ? (
                      <span>
                        {activeAttachment.width}×{activeAttachment.height}
                      </span>
                    ) : null}
                    <span>{activeAttachment.mime.replace("image/", "").toUpperCase()}</span>
                    {activeAttachment.sizeBytes ? (
                      <span>{formatBytes(activeAttachment.sizeBytes)}</span>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="viewer-attachment-caption">Pie de foto</Label>
                  <div className="flex gap-2">
                    <Input
                      id="viewer-attachment-caption"
                      name="viewerCaption"
                      autoComplete="off"
                      value={editCaption}
                      onChange={(e) => setEditCaption(e.target.value)}
                      placeholder="Describe qué debe imitar o evitar el agente…"
                      maxLength={300}
                      className="h-9"
                    />
                    <Button
                      type="button"
                      size="sm"
                      disabled={!metaDirty || savingMeta}
                      onClick={() => void handleSaveMeta()}
                      className="h-9 shrink-0"
                    >
                      {savingMeta ? (
                        <Spinner data-icon="inline-start" />
                      ) : (
                        <Save aria-hidden="true" data-icon="inline-start" />
                      )}
                      Guardar
                    </Button>
                  </div>
                </div>
              </div>

              <DialogFooter className="flex-row items-center justify-between sm:justify-between gap-2 pt-2 border-t border-border">
                {confirmDelete ? (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-destructive font-medium">
                      ¿Eliminar esta imagen?
                    </span>
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      disabled={deleting}
                      onClick={() => void handleDelete()}
                    >
                      {deleting ? (
                        <Spinner data-icon="inline-start" />
                      ) : (
                        <Check aria-hidden="true" data-icon="inline-start" />
                      )}
                      Confirmar
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={deleting}
                      onClick={() => setConfirmDelete(false)}
                    >
                      Cancelar
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setConfirmDelete(true)}
                    className="text-destructive hover:text-destructive border-destructive/30 hover:bg-destructive-soft"
                  >
                    <Trash2 aria-hidden="true" data-icon="inline-start" />
                    Eliminar imagen
                  </Button>
                )}

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setViewerIndex(null)}
                >
                  <X aria-hidden="true" data-icon="inline-start" />
                  Cerrar
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
