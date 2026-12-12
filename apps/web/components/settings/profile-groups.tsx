"use client";

import * as React from "react";
import { Plus, Trash2 } from "lucide-react";
import { SocialLinks, type Brand, type Business, type Preferences } from "@mos/schemas";
import { Button } from "@/components/ui/button";
import { CheckboxField, SelectField } from "@/components/ui/controls";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { deriveChannels } from "@/lib/channels";
import type { ProfileGroupId } from "@/lib/profile-requirements";

/** What one group changes; the shell sends it with the versions it read and clears the group's pending keys. */
export interface GroupChange {
  business?: Partial<Pick<Business, "contact" | "location" | "socialLinks" | "channels">>;
  brand?: Partial<Pick<Brand, "colors" | "fonts" | "logoPath" | "protagonists">>;
  preferences?: Preferences;
}

export interface GroupFormProps {
  business: Business;
  brand: Brand;
  preferences: Preferences;
  /** Validates nothing itself: returns the error text, or null once saved. */
  save: (change: GroupChange) => Promise<void>;
  saving: boolean;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const IMAGE_FILE = /\.(png|jpe?g|webp|svg)$/i;

function Actions({ saving, label = "Guardar" }: { saving: boolean; label?: string }) {
  return (
    <div className="flex justify-end">
      <Button type="submit" size="sm" disabled={saving}>
        {saving ? "Guardando…" : label}
      </Button>
    </div>
  );
}

function TextField({
  id,
  label,
  value,
  onChange,
  placeholder,
  description,
  invalid,
  type = "text",
}: {
  id: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  description?: string;
  invalid?: string | null;
  type?: string;
}) {
  return (
    <Field data-invalid={invalid ? true : undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        type={type}
        value={value}
        placeholder={placeholder}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={invalid ? `${id}-error` : description ? `${id}-hint` : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {invalid ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {invalid}
        </p>
      ) : description ? (
        <FieldDescription id={`${id}-hint`}>{description}</FieldDescription>
      ) : null}
    </Field>
  );
}

function useSubmit(run: () => Promise<void> | void) {
  return (event: React.FormEvent) => {
    event.preventDefault();
    void run();
  };
}

export function ContactForm({ business, save, saving }: GroupFormProps) {
  const [phone, setPhone] = React.useState(business.contact.phone ?? "");
  const [email, setEmail] = React.useState(business.contact.email ?? "");
  const [hours, setHours] = React.useState(business.contact.hours ?? "");
  const onSubmit = useSubmit(() =>
    save({
      business: {
        contact: {
          ...business.contact,
          phone: phone.trim() || undefined,
          email: email.trim() || undefined,
          hours: hours.trim() || undefined,
        },
      },
    }),
  );
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField id="cp-phone" label="Teléfono" value={phone} onChange={setPhone} placeholder="+34 600 000 000" />
        <TextField id="cp-email" label="Correo" type="email" value={email} onChange={setEmail} placeholder="hola@tunegocio.com" />
      </div>
      <TextField id="cp-hours" label="Horario" value={hours} onChange={setHours} placeholder="Mar-Dom 13:00-16:00 y 20:00-23:30" />
      <Actions saving={saving} />
    </form>
  );
}

export function LocationForm({ business, save, saving }: GroupFormProps) {
  const [address, setAddress] = React.useState(business.location.address ?? "");
  const [region, setRegion] = React.useState(business.location.region ?? "");
  const [country, setCountry] = React.useState(business.location.country ?? "");
  const onSubmit = useSubmit(() =>
    save({
      business: {
        location: {
          ...business.location,
          address: address.trim() || undefined,
          region: region.trim() || undefined,
          country: country.trim() || undefined,
        },
      },
    }),
  );
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      <TextField id="cp-address" label="Dirección" value={address} onChange={setAddress} placeholder="Calle Mayor 1, Valencia" />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField id="cp-region" label="Región" value={region} onChange={setRegion} />
        <TextField id="cp-country" label="País" value={country} onChange={setCountry} />
      </div>
      <Actions saving={saving} />
    </form>
  );
}

export function BrandVisualForm({ business, brand, save, saving }: GroupFormProps) {
  const [colors, setColors] = React.useState<string[]>(brand.colors);
  const [newColor, setNewColor] = React.useState("#B83823");
  const [heading, setHeading] = React.useState(brand.fonts.heading ?? "");
  const [body, setBody] = React.useState(brand.fonts.body ?? "");
  const [subtitles, setSubtitles] = React.useState(brand.fonts.subtitles ?? "");
  const [logoPath, setLogoPath] = React.useState(brand.logoPath ?? "");
  const [error, setError] = React.useState<string | null>(null);

  const addColor = () => {
    const color = newColor.trim().toUpperCase();
    if (HEX.test(color) && !colors.includes(color)) setColors([...colors, color]);
  };

  const onSubmit = useSubmit(async () => {
    const path = logoPath.trim();
    if (path && !IMAGE_FILE.test(path)) {
      setError("El logotipo debe ser un archivo .png, .jpg, .webp o .svg.");
      return;
    }
    setError(null);
    await save({
      brand: {
        colors,
        fonts: { heading: heading.trim() || undefined, body: body.trim() || undefined, subtitles: subtitles.trim() || undefined },
        logoPath: path || undefined,
      },
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">Colores de marca</legend>
        <ul className="flex flex-wrap gap-2">
          {colors.map((color) => (
            <li key={color} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background py-1 pr-1 pl-2 text-xs">
              <span aria-hidden="true" className="size-3.5 rounded-full border border-border" style={{ backgroundColor: color }} />
              <span className="font-mono">{color}</span>
              <Button type="button" variant="ghost" size="icon-xs" aria-label={`Quitar ${color}`} onClick={() => setColors(colors.filter((c) => c !== color))}>
                <Trash2 aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
        <div className="flex items-center gap-2">
          <Input aria-label="Nuevo color (hex)" value={newColor} className="w-36 font-mono" onChange={(event) => setNewColor(event.target.value)} />
          <Button type="button" variant="outline" size="sm" onClick={addColor} disabled={!HEX.test(newColor.trim())}>
            <Plus data-icon="inline-start" aria-hidden="true" />
            Añadir color
          </Button>
        </div>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField id="cp-font-heading" label="Fuente de títulos" value={heading} onChange={setHeading} />
        <TextField id="cp-font-body" label="Fuente de texto" value={body} onChange={setBody} />
        <TextField id="cp-font-subtitles" label="Fuente de subtítulos" value={subtitles} onChange={setSubtitles} />
      </div>
      <TextField
        id="cp-logo"
        label="Logotipo (archivo local)"
        value={logoPath}
        onChange={setLogoPath}
        placeholder="logo.png"
        invalid={error}
        description={`Solo local: copia el archivo en workspaces/${business.slug}/brand/ y escribe su ruta relativa. La subida desde la web llegará con el backend.`}
      />
      <Actions saving={saving} />
    </form>
  );
}

interface ProtagonistRow {
  name: string;
  role: string;
  mustAppear: boolean;
}

export function ProtagonistsForm({ brand, save, saving }: GroupFormProps) {
  const [rows, setRows] = React.useState<ProtagonistRow[]>(
    brand.protagonists.map((p) => ({ name: p.name, role: p.role ?? "", mustAppear: p.mustAppear })),
  );
  const patch = (index: number, change: Partial<ProtagonistRow>) =>
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...change } : row)));
  const onSubmit = useSubmit(() =>
    save({
      brand: {
        protagonists: rows
          .filter((row) => row.name.trim())
          .map((row) => ({ name: row.name.trim(), role: row.role.trim() || undefined, mustAppear: row.mustAppear })),
      },
    }),
  );
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      {rows.length === 0 ? <p className="text-xs text-muted-foreground">Nadie por ahora. Puedes guardar así y añadir personas cuando quieras.</p> : null}
      {rows.map((row, index) => (
        <div key={index} className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto_auto]">
          <TextField id={`cp-prot-name-${index}`} label="Nombre" value={row.name} onChange={(name) => patch(index, { name })} />
          <TextField id={`cp-prot-role-${index}`} label="Rol" value={row.role} onChange={(role) => patch(index, { role })} placeholder="Pizzaiolo" />
          <CheckboxField id={`cp-prot-must-${index}`} label="Debe salir" checked={row.mustAppear} onCheckedChange={(mustAppear) => patch(index, { mustAppear })} />
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Quitar a ${row.name || "la persona"}`} onClick={() => setRows(rows.filter((_, i) => i !== index))}>
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      ))}
      <div>
        <Button type="button" variant="outline" size="sm" onClick={() => setRows([...rows, { name: "", role: "", mustAppear: true }])}>
          <Plus data-icon="inline-start" aria-hidden="true" />
          Añadir persona
        </Button>
      </div>
      <Actions saving={saving} />
    </form>
  );
}

/** The whole preferences object with `editing` replaced piece by piece: a PUT must never drop `rules`. */
function withEditing(preferences: Preferences, editing: Partial<Preferences["editing"]>): Preferences {
  return { ...preferences, editing: { ...preferences.editing, ...editing } };
}

export function SubtitlesForm({ preferences, save, saving }: GroupFormProps) {
  const current = preferences.editing.subtitles;
  const [enabled, setEnabled] = React.useState(current.enabled);
  const [style, setStyle] = React.useState(current.style);
  const [position, setPosition] = React.useState(current.position);
  const [color, setColor] = React.useState(current.activeWordColor);
  const [error, setError] = React.useState<string | null>(null);
  const onSubmit = useSubmit(async () => {
    if (!HEX.test(color.trim())) {
      setError("Escribe el color como #RRGGBB, por ejemplo #E53935.");
      return;
    }
    setError(null);
    await save({
      preferences: withEditing(preferences, {
        subtitles: { ...current, enabled, style, position, activeWordColor: color.trim().toUpperCase() },
      }),
    });
  });
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      <CheckboxField id="cp-sub-enabled" label="Poner subtítulos en los vídeos" checked={enabled} onCheckedChange={setEnabled} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field>
          <FieldLabel htmlFor="cp-sub-style">Estilo</FieldLabel>
          <SelectField id="cp-sub-style" value={style} onValueChange={(v) => setStyle(v as typeof style)} options={[
            { value: "karaoke", label: "Karaoke (palabra activa)" }, { value: "static", label: "Estático" }, { value: "none", label: "Sin estilo" },
          ]} />
        </Field>
        <Field>
          <FieldLabel htmlFor="cp-sub-position">Posición</FieldLabel>
          <SelectField id="cp-sub-position" value={position} onValueChange={(v) => setPosition(v as typeof position)} options={[
            { value: "bottom", label: "Abajo" }, { value: "middle", label: "Centro" }, { value: "top", label: "Arriba" },
          ]} />
        </Field>
        <TextField id="cp-sub-color" label="Color de la palabra activa" value={color} onChange={setColor} invalid={error} />
      </div>
      <Actions saving={saving} />
    </form>
  );
}

export function ClosingCardForm({ preferences, save, saving }: GroupFormProps) {
  const current = preferences.editing.closingCard;
  const [enabled, setEnabled] = React.useState(current.enabled);
  const [duration, setDuration] = React.useState(String(current.durationSec));
  const [assetPath, setAssetPath] = React.useState(current.assetPath ?? "");
  const [error, setError] = React.useState<string | null>(null);
  const onSubmit = useSubmit(async () => {
    const seconds = Number(duration);
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 15) {
      setError("La duración debe estar entre 1 y 15 segundos.");
      return;
    }
    if (enabled && !IMAGE_FILE.test(assetPath.trim())) {
      setError("Indica el archivo de la tarjeta (.png, .jpg, .webp o .svg) o desactiva el cierre.");
      return;
    }
    setError(null);
    await save({
      preferences: withEditing(preferences, {
        closingCard: { enabled, durationSec: seconds, assetPath: assetPath.trim() || undefined },
      }),
    });
  });
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      <CheckboxField id="cp-close-enabled" label="Añadir una tarjeta de cierre al final" checked={enabled} onCheckedChange={setEnabled} />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField id="cp-close-duration" label="Duración (segundos)" type="number" value={duration} onChange={setDuration} />
        <TextField
          id="cp-close-asset"
          label="Archivo de la tarjeta (local)"
          value={assetPath}
          onChange={setAssetPath}
          placeholder="brand/cierre.png"
          invalid={error}
          description="Solo local: el archivo debe estar en la carpeta del negocio."
        />
      </div>
      <Actions saving={saving} />
    </form>
  );
}

export function MusicForm({ preferences, save, saving }: GroupFormProps) {
  const current = preferences.editing.music;
  const [enabled, setEnabled] = React.useState(current.enabled);
  const [source, setSource] = React.useState(current.source);
  const [mood, setMood] = React.useState(current.mood ?? "");
  const onSubmit = useSubmit(() =>
    save({
      preferences: withEditing(preferences, {
        music: { ...current, enabled, source: enabled && source === "none" ? "local" : source, mood: mood.trim() || undefined },
      }),
    }),
  );
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      <CheckboxField id="cp-music-enabled" label="Poner música de fondo" checked={enabled} onCheckedChange={setEnabled} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="cp-music-source">Origen</FieldLabel>
          <SelectField id="cp-music-source" value={source} onValueChange={(v) => setSource(v as typeof source)} options={[
            { value: "local", label: "Archivos del negocio" }, { value: "epidemic", label: "Epidemic Sound" }, { value: "none", label: "Ninguno" },
          ]} />
        </Field>
        <TextField id="cp-music-mood" label="Ambiente" value={mood} onChange={setMood} placeholder="Cálido, acústico" />
      </div>
      <Actions saving={saving} />
    </form>
  );
}

export function ColorProfileForm({ preferences, save, saving }: GroupFormProps) {
  const [profile, setProfile] = React.useState(preferences.editing.colorProfile);
  const onSubmit = useSubmit(() => save({ preferences: withEditing(preferences, { colorProfile: profile }) }));
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      <Field>
        <FieldLabel htmlFor="cp-color-profile">Perfil de color de los vídeos</FieldLabel>
        <SelectField id="cp-color-profile" value={profile} onValueChange={(v) => setProfile(v as typeof profile)} options={[
          { value: "natural", label: "Natural" }, { value: "warm-natural", label: "Natural cálido" }, { value: "none", label: "Sin corrección" },
        ]} />
      </Field>
      <Actions saving={saving} />
    </form>
  );
}

const SOCIAL_FIELDS = [
  ["instagram", "Instagram"],
  ["tiktok", "TikTok"],
  ["youtube", "YouTube"],
  ["facebook", "Facebook"],
  ["website", "Web"],
  ["x", "X"],
  ["linkedin", "LinkedIn"],
  ["googleBusiness", "Google Business"],
] as const;

export function SocialsForm({ business, save, saving }: GroupFormProps) {
  const [values, setValues] = React.useState<Record<string, string>>(() =>
    Object.fromEntries(SOCIAL_FIELDS.map(([key]) => [key, business.socialLinks?.[key] ?? ""])),
  );
  const [error, setError] = React.useState<string | null>(null);
  const onSubmit = useSubmit(async () => {
    const parsed = SocialLinks.safeParse(values);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Revisa los enlaces (usa una URL https:// o un @usuario).");
      return;
    }
    setError(null);
    const derived = deriveChannels(parsed.data);
    await save({
      business: {
        socialLinks: parsed.data,
        channels: [...derived, ...business.channels.filter((channel) => channel === "other")],
      },
    });
  });
  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {SOCIAL_FIELDS.map(([key, label]) => (
          <TextField key={key} id={`cp-social-${key}`} label={label} value={values[key] ?? ""} onChange={(next) => setValues({ ...values, [key]: next })} />
        ))}
      </div>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
      <Actions saving={saving} />
    </form>
  );
}

export const GROUP_FORMS: Record<ProfileGroupId, { title: string; description: string; Form: (props: GroupFormProps) => React.ReactElement }> = {
  contact: { title: "Contacto", description: "Teléfono, correo y horario. Los usa el sitio web.", Form: ContactForm },
  location: { title: "Ubicación", description: "Dónde está tu negocio. El sitio la muestra en el mapa y el pie.", Form: LocationForm },
  "brand-visual": { title: "Marca visual", description: "Colores, tipografías y logotipo del sitio y de los vídeos.", Form: BrandVisualForm },
  protagonists: { title: "Protagonistas", description: "Quién sale en cámara y quién debe aparecer siempre.", Form: ProtagonistsForm },
  subtitles: { title: "Subtítulos", description: "Cómo se ven los subtítulos de tus reels.", Form: SubtitlesForm },
  "closing-card": { title: "Tarjeta de cierre", description: "Imagen final de tus vídeos.", Form: ClosingCardForm },
  music: { title: "Música", description: "Música de fondo de tus vídeos.", Form: MusicForm },
  "color-profile": { title: "Perfil de color", description: "Corrección de color aplicada al editar.", Form: ColorProfileForm },
  socials: { title: "Redes y web", description: "Tus perfiles. Las analíticas y el sitio los leen.", Form: SocialsForm },
};
