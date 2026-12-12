"use client";

import * as React from "react";
import {
  CreatePieceRequest,
  Platform,
  type BusinessStyle,
  type Campaign,
  type ContentItem,
  type MediaAsset,
  type StyleReference,
} from "@mos/schemas";
import { Button } from "@/components/ui/button";
import { CreateCampaignForm } from "./create-campaign.tsx";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useProfileGate } from "@/components/workspace/missing-profile-notice";
import { api } from "@/lib/api";
import { intakeError } from "@/lib/intake-upload";
import { referenceDisplayTitle } from "@/lib/style-reference-helpers";
import { PLATFORM_LABELS } from "@/lib/utils";

const selectClass = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring";

export function CreatePiece({ businessId, assetIds, onCreated, onCampaignCreated }: {
  businessId: string; assetIds: string[]; onCreated(content: ContentItem): void; onCampaignCreated?(campaign: Campaign): void;
}) {
  const [inventory, setInventory] = React.useState<{
    assets: MediaAsset[];
    campaigns: Campaign[];
    styles: BusinessStyle[];
    references: StyleReference[];
  }>();
  const [selected, setSelected] = React.useState(() => new Set(assetIds.slice(0, 60)));
  const [loadingError, setLoadingError] = React.useState("");
  const [error, setError] = React.useState("");
  const [filter, setFilter] = React.useState("");
  const [working, setWorking] = React.useState(false);
  const [reload, setReload] = React.useState(0);
  const [campaignId, setCampaignId] = React.useState("");
  const [creatingCampaign, setCreatingCampaign] = React.useState(false);
  const prefix = React.useId();
  const requestId = React.useRef<string | null>(null);
  const busy = React.useRef(false);
  const profileGate = useProfileGate("create-piece", businessId);
  const createCampaignButton = React.useRef<HTMLButtonElement>(null);
  const restoreCampaignFocus = React.useRef(false);

  // Cancelling the campaign form unhides the piece form; hand the focus back to the button that opened it.
  React.useEffect(() => {
    if (creatingCampaign || !restoreCampaignFocus.current) return;
    restoreCampaignFocus.current = false;
    createCampaignButton.current?.focus();
  }, [creatingCampaign]);

  React.useEffect(() => {
    let active = true;
    void Promise.all([
      api.listAssets(businessId),
      api.listCampaigns(businessId),
      api.listBusinessStyles?.(businessId)?.catch(() => [] as BusinessStyle[]) ??
        Promise.resolve([] as BusinessStyle[]),
      api.listStyleReferences?.(businessId)?.catch(() => [] as StyleReference[]) ??
        Promise.resolve([] as StyleReference[]),
    ])
      .then(([assets, campaigns, styles, references]) => {
        if (active) {
          setInventory({
            assets: assets.filter((asset) => asset.businessId === businessId),
            campaigns: campaigns.filter((campaign) => campaign.businessId === businessId),
            styles: styles.filter((style) => style.businessId === businessId),
            references: references.filter(
              (ref) => ref.businessId === businessId && ref.status === "ready"
            ),
          });
        }
      })
      .catch((reason) => { if (active) setLoadingError(intakeError(reason)); });
    return () => { active = false; };
  }, [businessId, reload]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    const form = new FormData(event.currentTarget);
    requestId.current ??= crypto.randomUUID();
    const rawStyleChoice = String(form.get("styleChoice") ?? "");
    const styleSelection = rawStyleChoice.startsWith("style:")
      ? { styleId: rawStyleChoice.slice("style:".length) }
      : rawStyleChoice.startsWith("ref:")
        ? { styleReferenceId: rawStyleChoice.slice("ref:".length) }
        : {};
    const input = CreatePieceRequest.safeParse({
      requestId: requestId.current, title: form.get("title"), objective: form.get("objective"), platform: form.get("platform"),
      campaignId: form.get("campaign"), assetIds: Array.from(selected),
      ...styleSelection,
    });
    if (!input.success) { setError("Completa los campos y selecciona entre 1 y 60 archivos."); return; }
    if (!inventory?.assets.some(({ id, kind }) => selected.has(id) && ["video", "photo", "live-photo-motion"].includes(kind))) {
      setError("Selecciona al menos un vídeo o una foto para crear una vista previa.");
      return;
    }
    profileGate.guard(() => void create(input.data));
  }

  async function create(data: CreatePieceRequest) {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    setError("");
    try { onCreated((await api.createPiece(businessId, data)).content); }
    catch (reason) { setError(intakeError(reason)); }
    finally { busy.current = false; setWorking(false); }
  }

  if (loadingError) return <div className="flex flex-col gap-3">
    <p role="alert" className="text-sm text-destructive">{loadingError}</p>
    <Button type="button" variant="outline" onClick={() => { setLoadingError(""); setReload((count) => count + 1); }}>Volver a cargar</Button>
  </div>;
  if (!inventory) return <p role="status" className="text-sm text-muted-foreground">Cargando inventario y campañas…</p>;
  const afterFilter = inventory.assets.filter(({ fileName }) => fileName.toLowerCase().includes(filter.toLowerCase()));
  return (<>
    {creatingCampaign && (
      <div className="flex min-w-0 flex-col gap-3">
        <p className="text-sm font-medium">Nueva campaña</p>
        <CreateCampaignForm businessId={businessId} onCancel={() => { restoreCampaignFocus.current = true; setCreatingCampaign(false); }}
          onCreated={(campaign) => {
            setInventory((current) => current && { ...current, campaigns: [...current.campaigns, campaign] });
            setCampaignId(campaign.id);
            setCreatingCampaign(false);
            onCampaignCreated?.(campaign);
          }} />
      </div>
    )}
    <form onSubmit={submit} hidden={creatingCampaign} className="flex min-w-0 flex-col gap-4">
      <FieldGroup className="gap-4">
        <Field><FieldLabel htmlFor={prefix + "-title"}>Título</FieldLabel><Input id={prefix + "-title"} name="title" required maxLength={120} autoComplete="off" /></Field>
        <Field><FieldLabel htmlFor={prefix + "-objective"}>Objetivo</FieldLabel><Textarea id={prefix + "-objective"} name="objective" required maxLength={1000} rows={2} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor={prefix + "-platform"}>Red</FieldLabel>
            <select className={selectClass} id={prefix + "-platform"} name="platform" defaultValue="instagram">
              {Platform.options.map((platform) => <option key={platform} value={platform}>{PLATFORM_LABELS[platform]}</option>)}
            </select>
          </Field>
          <Field>
            <FieldLabel htmlFor={prefix + "-campaign"}>Campaña</FieldLabel>
            <select className={selectClass} id={prefix + "-campaign"} name="campaign" required value={campaignId} onChange={(event) => setCampaignId(event.target.value)}>
              <option value="">Elige una campaña</option>
              {inventory.campaigns.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
            </select>
            {!inventory.campaigns.length && <>
              <FieldDescription>El negocio aún no tiene campañas. Crea una para poder crear la pieza.</FieldDescription>
              <Button ref={createCampaignButton} type="button" variant="outline" size="sm" className="self-start" onClick={() => setCreatingCampaign(true)}>Crear campaña</Button>
            </>}
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor={prefix + "-style"}>Estilo (opcional)</FieldLabel>
          <select className={selectClass} id={prefix + "-style"} name="styleChoice" defaultValue="">
            <option value="">Sin estilo específico</option>
            {inventory.styles.length > 0 ? (
              <optgroup label="Estilos del negocio">
                {inventory.styles.map((style) => (
                  <option key={style.id} value={`style:${style.id}`}>
                    {style.name}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {inventory.references.length > 0 ? (
              <optgroup label="Referencias listas">
                {inventory.references.map((ref) => (
                  <option key={ref.id} value={`ref:${ref.id}`}>
                    {referenceDisplayTitle(ref)}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
          <FieldDescription>
            {inventory.styles.length || inventory.references.length
              ? "Aplica un estilo guardado o una referencia lista como guía de ritmo, color y subtítulos."
              : "Añade una referencia en Estudio › Estilos para poder seleccionarla aquí."}
          </FieldDescription>
        </Field>
      </FieldGroup>
      <FieldSet className="gap-2">
        <FieldLegend variant="label" className="mb-1">Material del inventario · {selected.size} seleccionados</FieldLegend>
        <Input aria-label="Filtrar material" name="media-filter" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Buscar por nombre…" />
        <div className="max-h-36 overflow-auto rounded-lg border sm:max-h-44">
          {afterFilter.length ? afterFilter.map((asset) => (
            <label key={asset.id} className="flex min-h-9 items-center gap-2 border-b px-3 py-1.5 text-sm last:border-b-0 [content-visibility:auto]">
              <input type="checkbox" className="accent-primary" checked={selected.has(asset.id)} disabled={working || selected.size >= 60 && !selected.has(asset.id)}
                onChange={(event) => {
                  const checked = event.target.checked;
                  setSelected((previous) => {
                    const next = new Set(previous);
                    if (checked) next.add(asset.id);
                    else next.delete(asset.id);
                    return next;
                  });
                }} />
              <span className="min-w-0 break-all">{asset.fileName}</span>
            </label>
          )) : <p className="p-3 text-sm text-muted-foreground">No hay archivos para mostrar.</p>}
        </div>
      </FieldSet>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex justify-end"><Button type="submit" disabled={working || !inventory.campaigns.length}>
        {working ? "Preparando pieza…" : "Crear pieza"}
      </Button></div>
      {profileGate.dialog}
    </form>
  </>);
}
