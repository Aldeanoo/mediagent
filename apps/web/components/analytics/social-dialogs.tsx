"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, FileUp, Link2, Save } from "lucide-react";
import { toast } from "sonner";
import {
  SocialLinks,
  type Business,
  type CsvImportProvider,
  type ImportCsvResponse,
} from "@mos/schemas";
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
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";

const nativeSelectClass =
  "flex h-9 w-full rounded-md border border-input bg-card px-3 py-1 text-sm text-foreground shadow-2xs transition-[border-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

export function EditSocialLinksDialog({
  open,
  onOpenChange,
  business,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  business: Business;
  onSaved: (updated: Business) => void;
}) {
  const initial = business.socialLinks ?? {};
  const [instagram, setInstagram] = useState(initial.instagram ?? business.contact.social?.instagram ?? "");
  const [tiktok, setTiktok] = useState(initial.tiktok ?? business.contact.social?.tiktok ?? "");
  const [youtube, setYoutube] = useState(initial.youtube ?? business.contact.social?.youtube ?? "");
  const [facebook, setFacebook] = useState(initial.facebook ?? business.contact.social?.facebook ?? "");
  const [x, setX] = useState(initial.x ?? business.contact.social?.x ?? "");
  const [linkedin, setLinkedin] = useState(initial.linkedin ?? business.contact.social?.linkedin ?? "");
  const [googleBusiness, setGoogleBusiness] = useState(initial.googleBusiness ?? "");
  const [website, setWebsite] = useState(initial.website ?? business.contact.website ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setError(undefined);

    const parsed = SocialLinks.safeParse({
      instagram,
      tiktok,
      youtube,
      facebook,
      x,
      linkedin,
      googleBusiness,
      website,
    });
    if (!parsed.success) {
      setError(
        parsed.error.issues[0]?.message ??
          "Revisa los enlaces introducidos (usa una URL https:// o un @usuario)."
      );
      return;
    }

    setSaving(true);
    try {
      const updated = await api.updateBusiness(business.id, {
        socialLinks: parsed.data,
        contact: {
          ...business.contact,
          website: parsed.data.website ?? business.contact.website,
          social: {
            ...business.contact.social,
            ...(parsed.data.instagram ? { instagram: parsed.data.instagram } : {}),
            ...(parsed.data.tiktok ? { tiktok: parsed.data.tiktok } : {}),
            ...(parsed.data.youtube ? { youtube: parsed.data.youtube } : {}),
            ...(parsed.data.facebook ? { facebook: parsed.data.facebook } : {}),
            ...(parsed.data.x ? { x: parsed.data.x } : {}),
            ...(parsed.data.linkedin ? { linkedin: parsed.data.linkedin } : {}),
          },
        },
        expectedVersion: business.version,
      });
      toast.success("Enlaces de redes actualizados");
      onSaved(updated);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron guardar los enlaces.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto overscroll-contain">
        <DialogHeader>
          <DialogTitle className="font-sans text-lg font-semibold flex items-center gap-2">
            <Link2 aria-hidden="true" className="size-4 text-primary" />
            Enlaces de redes y web del negocio
          </DialogTitle>
          <DialogDescription>
            Escribe un <code translate="no" className="font-mono">@usuario</code> o pega la URL completa. Todos los campos son opcionales.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <FieldGroup className="gap-3.5">
            <div className="grid gap-3.5 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="dlg-social-ig">Instagram</FieldLabel>
                <Input
                  id="dlg-social-ig"
                  spellCheck={false}
                  placeholder="@tunegocio o https://instagram.com/…"
                  value={instagram}
                  onChange={(e) => setInstagram(e.target.value)}
                  className="h-9"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="dlg-social-tt">TikTok</FieldLabel>
                <Input
                  id="dlg-social-tt"
                  spellCheck={false}
                  placeholder="@tunegocio o https://tiktok.com/@…"
                  value={tiktok}
                  onChange={(e) => setTiktok(e.target.value)}
                  className="h-9"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="dlg-social-yt">YouTube</FieldLabel>
                <Input
                  id="dlg-social-yt"
                  spellCheck={false}
                  placeholder="@tucanal o https://youtube.com/@…"
                  value={youtube}
                  onChange={(e) => setYoutube(e.target.value)}
                  className="h-9"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="dlg-social-fb">Facebook</FieldLabel>
                <Input
                  id="dlg-social-fb"
                  spellCheck={false}
                  placeholder="@tupagina o https://facebook.com/…"
                  value={facebook}
                  onChange={(e) => setFacebook(e.target.value)}
                  className="h-9"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="dlg-social-x">X (Twitter)</FieldLabel>
                <Input
                  id="dlg-social-x"
                  spellCheck={false}
                  placeholder="@tunegocio o https://x.com/…"
                  value={x}
                  onChange={(e) => setX(e.target.value)}
                  className="h-9"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="dlg-social-li">LinkedIn</FieldLabel>
                <Input
                  id="dlg-social-li"
                  spellCheck={false}
                  placeholder="tu-empresa o https://linkedin.com/company/…"
                  value={linkedin}
                  onChange={(e) => setLinkedin(e.target.value)}
                  className="h-9"
                />
              </Field>
              <Field className="sm:col-span-2">
                <FieldLabel htmlFor="dlg-social-gbp">Perfil de Empresa en Google</FieldLabel>
                <Input
                  id="dlg-social-gbp"
                  type="url"
                  spellCheck={false}
                  placeholder="https://maps.app.goo.gl/…"
                  value={googleBusiness}
                  onChange={(e) => setGoogleBusiness(e.target.value)}
                  className="h-9"
                />
              </Field>
              <Field className="sm:col-span-2">
                <FieldLabel htmlFor="dlg-social-web">Sitio web</FieldLabel>
                <Input
                  id="dlg-social-web"
                  type="url"
                  spellCheck={false}
                  placeholder="https://tunegocio.com"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  className="h-9"
                />
              </Field>
            </div>
          </FieldGroup>

          {error ? (
            <Alert variant="destructive" role="alert" className="border-destructive/30 bg-destructive-soft/70 py-2.5">
              <AlertCircle aria-hidden="true" />
              <AlertDescription className="text-xs text-destructive">{error}</AlertDescription>
            </Alert>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? <Spinner aria-hidden="true" data-icon="inline-start" /> : <Save aria-hidden="true" data-icon="inline-start" />}
              {saving ? "Guardando…" : "Guardar enlaces"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const CSV_EXPORT_HELP: Record<CsvImportProvider, string> = {
  instagram: "Meta Business Suite → Estadísticas → Contenido → Exportar datos (CSV).",
  facebook: "Meta Business Suite → Estadísticas → Contenido → Exportar datos (CSV).",
  meta: "Meta Business Suite → Estadísticas → Contenido → Exportar datos (CSV).",
  tiktok: "TikTok Studio → Analíticas → Contenido → Descargar datos (CSV UTF-8).",
  youtube: "YouTube Studio → Estadísticas → Modo avanzado → Exportar vista actual (.csv).",
};

export function ImportCsvDialog({
  open,
  onOpenChange,
  businessId,
  defaultProvider = "instagram",
  onImported,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  businessId: string;
  defaultProvider?: CsvImportProvider;
  onImported: (result: ImportCsvResponse) => void;
}) {
  const [provider, setProvider] = useState<CsvImportProvider>(defaultProvider);
  const [fileName, setFileName] = useState<string>();
  const [csv, setCsv] = useState("");
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<ImportCsvResponse>();

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(undefined);
    setFileName(file.name);
    try {
      const text = await file.text();
      setCsv(text);
    } catch {
      setError("No se pudo leer el archivo seleccionado.");
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (importing) return;
    setError(undefined);
    setResult(undefined);

    if (!csv.trim()) {
      setError("Selecciona un archivo CSV o pega el contenido exportado antes de importar.");
      return;
    }

    setImporting(true);
    try {
      const res = await api.importAnalyticsCsv(businessId, {
        provider,
        csv: csv.trim(),
        fileName,
      });
      setResult(res);
      toast.success(
        `CSV importado: ${res.importedPosts} publicaciones y ${res.importedDaily} registros diarios`
      );
      onImported(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo importar el CSV.");
    } finally {
      setImporting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto overscroll-contain">
        <DialogHeader>
          <DialogTitle className="font-sans text-lg font-semibold flex items-center gap-2">
            <FileUp aria-hidden="true" className="size-4 text-primary" />
            Importar exportación nativa (CSV)
          </DialogTitle>
          <DialogDescription>
            Vía gratuita y de máxima precisión: conserva alcance, impresiones, guardados y retención sin esperar a revisiones de API.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel htmlFor="csv-provider">Plataforma de origen</FieldLabel>
              <select
                id="csv-provider"
                className={nativeSelectClass}
                value={provider}
                onChange={(e) => setProvider(e.target.value as CsvImportProvider)}
              >
                <option value="instagram">Instagram (Meta Business Suite)</option>
                <option value="facebook">Facebook (Meta Business Suite)</option>
                <option value="meta">Meta Business Suite (mixto IG + FB)</option>
                <option value="tiktok">TikTok Studio</option>
                <option value="youtube">YouTube Studio (Table data.csv)</option>
              </select>
              <FieldDescription className="text-xs">{CSV_EXPORT_HELP[provider]}</FieldDescription>
            </Field>

            <Field>
              <FieldLabel htmlFor="csv-file-input">Archivo CSV (.csv)</FieldLabel>
              <Input
                id="csv-file-input"
                type="file"
                accept=".csv,text/csv,text/plain"
                onChange={(e) => void handleFileChange(e)}
                className="h-9 cursor-pointer file:mr-3 file:text-xs file:font-medium"
              />
              {fileName ? (
                <FieldDescription className="font-mono text-xs">
                  Archivo cargado: {fileName}
                </FieldDescription>
              ) : null}
            </Field>

            <Field>
              <FieldLabel htmlFor="csv-raw-text">O pega aquí el contenido CSV</FieldLabel>
              <Textarea
                id="csv-raw-text"
                rows={5}
                spellCheck={false}
                placeholder="Título,Fecha,Alcance,Reproducciones,Me gusta,Comentarios,Guardados…"
                value={csv}
                onChange={(e) => setCsv(e.target.value)}
                className="font-mono text-xs"
              />
            </Field>
          </FieldGroup>

          {error ? (
            <Alert variant="destructive" role="alert" className="border-destructive/30 bg-destructive-soft/70 py-2.5">
              <AlertCircle aria-hidden="true" />
              <AlertDescription className="text-xs text-destructive">{error}</AlertDescription>
            </Alert>
          ) : null}

          {result ? (
            <div
              role="status"
              className="flex items-start gap-2 rounded-lg border border-success/25 bg-success-soft px-3 py-2.5 text-xs text-foreground"
            >
              <CheckCircle2 aria-hidden="true" className="size-4 shrink-0 text-success mt-0.5" />
              <div className="flex flex-col gap-0.5">
                <span className="font-medium">
                  Importación completada ({result.importedPosts} publicaciones · {result.importedDaily} días)
                </span>
                <span className="text-muted-foreground">
                  {result.matchedContentCount > 0
                    ? `${result.matchedContentCount} publicación(es) enlazadas automáticamente con el estudio de contenido.`
                    : "Datos guardados y normalizados en el negocio."}
                </span>
              </div>
            </div>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cerrar
            </Button>
            <Button type="submit" size="sm" disabled={importing}>
              {importing ? <Spinner aria-hidden="true" data-icon="inline-start" /> : <FileUp aria-hidden="true" data-icon="inline-start" />}
              {importing ? "Importando…" : "Importar métricas"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
