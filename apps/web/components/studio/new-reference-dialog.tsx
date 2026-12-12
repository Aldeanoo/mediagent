"use client";

import * as React from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clapperboard,
  Film,
  Globe,
  Link2,
  PlaySquare,
  Tv,
  Upload,
  Video,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  MAX_UPLOAD_BYTES,
  publicReferenceLink,
  type JobHandle,
  type StyleReference,
} from "@mos/schemas";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { ToneBadge } from "@/components/studio/ui-primitives";
import { api } from "@/lib/api";
import {
  computeFileSha256,
  STYLE_PLATFORM_NAMES,
  STYLE_VIDEO_ACCEPT,
  validateStyleVideoFile,
  type ValidatedStyleVideoFile,
} from "@/lib/style-reference-helpers";
import { cn, formatBytes } from "@/lib/utils";

function PlatformIcon({ platform, className }: { platform: string; className?: string }) {
  switch (platform) {
    case "youtube":
      return <PlaySquare aria-hidden="true" className={className} />;
    case "instagram":
      return <Clapperboard aria-hidden="true" className={className} />;
    case "tiktok":
      return <Film aria-hidden="true" className={className} />;
    case "vimeo":
      return <Video aria-hidden="true" className={className} />;
    case "facebook":
      return <Tv aria-hidden="true" className={className} />;
    default:
      return <Globe aria-hidden="true" className={className} />;
  }
}

export interface NewReferenceDialogProps {
  businessId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (result: { reference: StyleReference; job: JobHandle }) => void;
  returnFocusRef?: React.RefObject<HTMLButtonElement | null>;
}

export function NewReferenceDialog({
  businessId,
  open,
  onOpenChange,
  onCreated,
  returnFocusRef,
}: NewReferenceDialogProps) {
  const [mode, setMode] = React.useState<"upload" | "link">("link");
  const [url, setUrl] = React.useState("");
  const [brief, setBrief] = React.useState("");
  const [selectedFile, setSelectedFile] = React.useState<ValidatedStyleVideoFile | null>(null);
  const [dragging, setDragging] = React.useState(false);
  const [fileError, setFileError] = React.useState<string | null>(null);
  const [fileOversized, setFileOversized] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [stageLabel, setStageLabel] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const detectedLink = React.useMemo(() => {
    const trimmed = url.trim();
    if (!trimmed) return null;
    return publicReferenceLink(trimmed) ?? null;
  }, [url]);

  const urlHasError = url.trim().length > 0 && !detectedLink;

  const resetForm = React.useCallback(() => {
    setUrl("");
    setBrief("");
    setSelectedFile(null);
    setFileError(null);
    setFileOversized(false);
    setFormError(null);
    setStageLabel(null);
    setDragging(false);
  }, []);

  const handleFileCandidate = (file: File | undefined) => {
    setFormError(null);
    if (!file) return;
    const check = validateStyleVideoFile(file);
    if (!check.ok) {
      setSelectedFile(null);
      setFileError(check.error);
      setFileOversized(Boolean(check.oversized));
      return;
    }
    setFileError(null);
    setFileOversized(false);
    setSelectedFile(check.value);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);

    const trimmedBrief = brief.trim();
    if (!trimmedBrief) {
      setFormError("Describe brevemente qué quieres conservar de este vídeo de referencia.");
      return;
    }

    if (mode === "link") {
      const parsed = publicReferenceLink(url.trim());
      if (!parsed) {
        setFormError(
          "Introduce un enlace HTTPS válido a un vídeo público de TikTok, Instagram, YouTube, Vimeo o Facebook."
        );
        return;
      }
      setSubmitting(true);
      setStageLabel("Registrando enlace de referencia…");
      try {
        const result = await api.createStyleReferenceLink(businessId, {
          url: parsed.url,
          userBrief: trimmedBrief,
        });
        toast.success("Referencia añadida. El equipo local iniciará el análisis.");
        resetForm();
        onOpenChange(false);
        onCreated(result);
      } catch (err) {
        setFormError(
          err instanceof Error ? err.message : "No se pudo registrar el enlace de referencia."
        );
      } finally {
        setSubmitting(false);
        setStageLabel(null);
      }
      return;
    }

    if (!selectedFile) {
      setFormError(
        fileError ?? "Selecciona o arrastra un vídeo MP4, MOV, WebM o M4V de hasta 50 MB."
      );
      return;
    }

    setSubmitting(true);
    try {
      setStageLabel("Calculando huella SHA-256 del vídeo…");
      const sha256 = await computeFileSha256(selectedFile.file);

      setStageLabel("Reservando subida segura…");
      const ticket = await api.requestStyleReferenceUpload(businessId, {
        fileName: selectedFile.fileName,
        mime: selectedFile.mime,
        sizeBytes: selectedFile.sizeBytes,
        userBrief: trimmedBrief,
      });

      if (!api.isMock) {
        setStageLabel("Subiendo archivo al almacenamiento…");
        const putRes = await fetch(ticket.uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": selectedFile.mime },
          body: selectedFile.file,
        });
        if (!putRes.ok) {
          throw new Error(
            `No se pudo subir el vídeo al almacenamiento (HTTP ${putRes.status}).`
          );
        }
      }

      setStageLabel("Confirmando y encolando análisis…");
      const result = await api.completeStyleReferenceUpload(businessId, {
        uploadId: ticket.uploadId,
        sha256,
      });

      toast.success("Vídeo subido. El análisis de estilo está en curso.");
      resetForm();
      onOpenChange(false);
      onCreated(result);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "No se pudo subir el vídeo de referencia."
      );
    } finally {
      setSubmitting(false);
      setStageLabel(null);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && submitting) return;
        if (!next) resetForm();
        onOpenChange(next);
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto overscroll-contain sm:max-w-xl"
        onCloseAutoFocus={(event) => {
          if (!returnFocusRef?.current) return;
          event.preventDefault();
          returnFocusRef.current.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Nueva referencia de estilo</DialogTitle>
          <DialogDescription>
            Sube un vídeo o pega un enlace público para extraer su ritmo de cortes, gancho, color, subtítulos y estructura.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="flex min-w-0 flex-col gap-4">
          <Tabs
            value={mode}
            onValueChange={(value) => {
              setMode(value as "upload" | "link");
              setFormError(null);
            }}
            className="gap-3"
          >
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="link" disabled={submitting} className="gap-1.5">
                <Link2 aria-hidden="true" className="size-3.5" />
                Pegar enlace
              </TabsTrigger>
              <TabsTrigger value="upload" disabled={submitting} className="gap-1.5">
                <Upload aria-hidden="true" className="size-3.5" />
                Subir archivo
              </TabsTrigger>
            </TabsList>

            <TabsContent value="link" className="mt-0 flex flex-col gap-2.5">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="style-ref-url">Enlace del vídeo público</Label>
                  {detectedLink ? (
                    <ToneBadge tone="success" className="gap-1 text-[11px]">
                      <PlatformIcon platform={detectedLink.platform} className="size-3" />
                      {STYLE_PLATFORM_NAMES[detectedLink.platform] ?? detectedLink.platform}
                    </ToneBadge>
                  ) : null}
                </div>
                <Input
                  id="style-ref-url"
                  name="referenceUrl"
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={submitting}
                  value={url}
                  onChange={(event) => {
                    setUrl(event.target.value);
                    setFormError(null);
                  }}
                  aria-invalid={urlHasError || undefined}
                  aria-describedby="style-ref-url-hint"
                  placeholder="https://www.instagram.com/reel/… o https://www.tiktok.com/@…/video/…"
                  className="h-9"
                />
                <p
                  id="style-ref-url-hint"
                  className={cn(
                    "text-xs leading-relaxed",
                    urlHasError ? "text-destructive" : "text-muted-foreground"
                  )}
                >
                  {urlHasError
                    ? "Enlace no reconocido. Usa una URL HTTPS pública de TikTok, Instagram, YouTube, Vimeo o Facebook."
                    : "Admite vídeos públicos de TikTok, Instagram Reels, YouTube (incluidos Shorts), Vimeo y Facebook."}
                </p>
              </div>
            </TabsContent>

            <TabsContent value="upload" className="mt-0 flex flex-col gap-2.5">
              <div
                role="region"
                aria-label="Zona para arrastrar o seleccionar un vídeo de referencia"
                tabIndex={0}
                onDragOver={(event) => {
                  event.preventDefault();
                  if (!submitting) setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragging(false);
                  if (!submitting) handleFileCandidate(event.dataTransfer.files[0]);
                }}
                onKeyDown={(event) => {
                  if ((event.key === "Enter" || event.key === " ") && !submitting) {
                    event.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={cn(
                  "flex flex-col gap-3 rounded-lg border border-dashed p-4 text-xs transition-[background-color,border-color] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  dragging
                    ? "border-primary bg-primary-soft/60 text-foreground"
                    : "border-input bg-muted/30 text-muted-foreground hover:border-foreground/30"
                )}
              >
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Upload aria-hidden="true" className="size-4 shrink-0 mt-0.5 text-muted-foreground" />
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="font-medium text-foreground">
                        {dragging
                          ? "Suelta el vídeo aquí"
                          : "Arrastra un vídeo o selecciona un archivo"}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        MP4, MOV, WebM o M4V · Máximo {formatBytes(MAX_UPLOAD_BYTES)} en subida web
                      </span>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={submitting}
                    onClick={() => fileInputRef.current?.click()}
                    className="h-8 shrink-0 self-start sm:self-center"
                  >
                    Seleccionar vídeo
                  </Button>
                </div>

                <input
                  ref={fileInputRef}
                  id="style-ref-file"
                  type="file"
                  accept={STYLE_VIDEO_ACCEPT}
                  className="sr-only"
                  aria-label="Seleccionar archivo de vídeo de referencia"
                  onChange={(event) => {
                    handleFileCandidate(event.target.files?.[0]);
                    event.target.value = "";
                  }}
                />

                {selectedFile ? (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-success" />
                      <div className="min-w-0">
                        <p className="font-medium text-foreground truncate">
                          {selectedFile.fileName}
                        </p>
                        <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                          {formatBytes(selectedFile.sizeBytes)} · {selectedFile.mime}
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-7 shrink-0"
                      aria-label="Quitar archivo seleccionado"
                      disabled={submitting}
                      onClick={() => {
                        setSelectedFile(null);
                        setFileError(null);
                        setFileOversized(false);
                      }}
                    >
                      <X aria-hidden="true" className="size-3.5" />
                    </Button>
                  </div>
                ) : null}
              </div>

              {fileError ? (
                <Alert
                  variant="destructive"
                  className="border-destructive/30 bg-destructive-soft py-2.5"
                >
                  <AlertCircle aria-hidden="true" />
                  <AlertDescription className="text-xs leading-relaxed text-destructive">
                    {fileError}
                    {fileOversized ? (
                      <span className="mt-1 block font-mono text-[11px] text-foreground">
                        MCP local: add_style_reference(filePath, userBrief)
                      </span>
                    ) : null}
                  </AlertDescription>
                </Alert>
              ) : null}
            </TabsContent>
          </Tabs>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="style-ref-brief">Indicaciones del estilo</Label>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {brief.length}/2000
              </span>
            </div>
            <Textarea
              id="style-ref-brief"
              name="userBrief"
              rows={3}
              maxLength={2000}
              disabled={submitting}
              value={brief}
              onChange={(event) => {
                setBrief(event.target.value);
                setFormError(null);
              }}
              placeholder="Quiero que el vídeo sea con este estilo, con planos cortos, cortes al ritmo de la música y subtítulos grandes abajo…"
              aria-describedby="style-ref-brief-hint"
            />
            <p id="style-ref-brief-hint" className="text-[11px] text-muted-foreground leading-relaxed">
              Señala qué te interesa conservar (ritmo, gancho, encuadre, color, subtítulos, música o rótulos) y qué prefieres evitar.
            </p>
          </div>

          {formError ? (
            <Alert variant="destructive" className="border-destructive/30 bg-destructive-soft py-2.5">
              <AlertCircle aria-hidden="true" />
              <AlertDescription className="text-xs text-destructive">{formError}</AlertDescription>
            </Alert>
          ) : null}

          {stageLabel ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-foreground"
            >
              <Spinner className="size-3.5 shrink-0 text-primary" />
              <span>{stageLabel}</span>
            </div>
          ) : null}

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={submitting}>
                Cancelar
              </Button>
            </DialogClose>
            <Button type="submit" disabled={submitting}>
              {submitting ? <Spinner data-icon="inline-start" /> : null}
              {submitting ? "Enviando…" : "Analizar referencia"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
