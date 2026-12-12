"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  AppWindow,
  Clock3,
  Compass,
  Cpu,
  Eye,
  FileText,
  Globe,
  Laptop,
  MapPin,
  MousePointerClick,
  Radio,
  RotateCcw,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  TrendingDown,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import type {
  WebAnalyticsFilters,
  WebAnalyticsRangePreset,
  WebAnalyticsResponse,
  WebMetricItem,
} from "@mos/schemas";
import { EmptyStateCard, ToneBadge } from "@/components/studio/ui-primitives";
import { PageBody } from "@/components/workspace/page-layout";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { WebTrafficChart } from "./charts";
import { numberLabel, trafficMessages } from "./report-format";

const nativeSelectClass =
  "flex h-9 w-full rounded-md border border-input bg-card px-2.5 py-1 text-sm text-foreground shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

const regionNames =
  typeof Intl !== "undefined" && typeof Intl.DisplayNames === "function"
    ? new Intl.DisplayNames(["es"], { type: "region" })
    : null;

const DEVICE_LABELS: Record<string, string> = {
  mobile: "Móvil",
  desktop: "Ordenador",
  tablet: "Tablet",
  laptop: "Portátil",
};

const RANGE_LABELS: Record<WebAnalyticsRangePreset, string> = {
  "24h": "24 h",
  "7d": "7 d",
  "30d": "30 d",
  "90d": "90 d",
  custom: "Personalizado",
};

type FilterFieldKey =
  | "path"
  | "referrer"
  | "country"
  | "region"
  | "city"
  | "device"
  | "browser"
  | "os"
  | "language"
  | "utmSource"
  | "utmMedium"
  | "utmCampaign"
  | "event"
  | "hostname";

const FILTER_LABELS: Record<FilterFieldKey, string> = {
  path: "URL / página",
  referrer: "Referente",
  country: "País",
  region: "Región",
  city: "Ciudad",
  device: "Dispositivo",
  browser: "Navegador",
  os: "Sistema operativo",
  language: "Idioma",
  utmSource: "UTM Source",
  utmMedium: "UTM Medium",
  utmCampaign: "UTM Campaign",
  event: "Evento",
  hostname: "Hostname",
};

const FILTER_KEYS = Object.keys(FILTER_LABELS) as FilterFieldKey[];

type MetricViewKey = "all" | "traffic" | "audience";

const METRIC_VIEWS: Array<{ key: MetricViewKey; label: string }> = [
  { key: "all", label: "Todas" },
  { key: "traffic", label: "Tráfico y eventos" },
  { key: "audience", label: "Audiencia y tecnología" },
];

function formatCountryLabel(raw: string): string {
  if (/^[A-Z]{2}$/.test(raw) && regionNames) {
    try {
      return regionNames.of(raw) ?? raw;
    } catch {
      return raw;
    }
  }
  return raw;
}

function formatDeviceLabel(raw: string): string {
  return DEVICE_LABELS[raw.toLowerCase()] ?? raw;
}

function formatFilterChipValue(key: FilterFieldKey, value: string): string {
  if (key === "country") return formatCountryLabel(value.toUpperCase());
  if (key === "device") return formatDeviceLabel(value);
  return value;
}

function formatDurationLabel(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  if (mins === 0) return `${secs} s`;
  return `${mins} m ${secs} s`;
}

function deltaText(
  current: number,
  previous: number | undefined,
  invert = false,
): { label: string; tone: "good" | "bad" | "neutral" } | null {
  if (previous === undefined || previous === 0) return null;
  const pct = Math.round(((current - previous) / previous) * 1000) / 10;
  const sign = pct > 0 ? `+${pct}%` : `${pct}%`;
  const isGood = invert ? pct < 0 : pct > 0;
  const isBad = invert ? pct > 0 : pct < 0;
  return {
    label: `${sign} frente al periodo anterior`,
    tone: isGood ? "good" : isBad ? "bad" : "neutral",
  };
}

function isoDateDaysAgo(daysAgo: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

function countActiveDimensionFilters(filters: WebAnalyticsFilters): number {
  return FILTER_KEYS.reduce((acc, key) => (filters[key] ? acc + 1 : acc), 0);
}

function DimensionListCard({
  icon: Icon,
  title,
  description,
  items,
  emptyLabel,
  filterKey,
  activeValue,
  formatLabel,
  onToggleFilter,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  items: WebMetricItem[];
  emptyLabel: string;
  filterKey?: FilterFieldKey;
  activeValue?: string;
  formatLabel?: (raw: string) => string;
  onToggleFilter?: (key: FilterFieldKey, value: string) => void;
}) {
  const maxVal = items.reduce((max, item) => Math.max(max, item.value), 0);

  return (
    <Card className="min-w-0">
      <CardHeader className="pb-3">
        <CardTitle as="h2" className="flex items-center gap-2 text-base font-semibold">
          <Icon aria-hidden="true" className="size-4 shrink-0 text-primary" />
          {title}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="text-xs text-muted-foreground">{emptyLabel}</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {items.map((item) => {
              const display = formatLabel ? formatLabel(item.label) : item.label;
              const widthPct = maxVal > 0 ? Math.max(6, Math.round((item.value / maxVal) * 100)) : 0;
              const selected =
                Boolean(filterKey && activeValue) &&
                activeValue!.toLowerCase() === item.label.toLowerCase();

              const content = (
                <>
                  <div className="flex items-baseline justify-between gap-3 text-xs">
                    <span className="truncate font-medium text-foreground">{display}</span>
                    <span className="shrink-0 font-mono tabular-nums text-muted-foreground">
                      {numberLabel(item.value)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                    <div
                      className={cn(
                        "h-full rounded-full transition-[width] duration-200",
                        selected ? "bg-primary" : "bg-primary/70",
                      )}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </>
              );

              if (filterKey && onToggleFilter) {
                return (
                  <li key={item.label}>
                    <button
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onToggleFilter(filterKey, item.label)}
                      className={cn(
                        "flex w-full cursor-pointer flex-col gap-1 rounded-md px-2 py-1.5 text-left transition-colors duration-150 hover:bg-accent/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        selected && "bg-primary-soft/80 ring-1 ring-primary/35",
                      )}
                    >
                      {content}
                    </button>
                  </li>
                );
              }

              return (
                <li key={item.label} className="flex flex-col gap-1 px-2 py-1">
                  {content}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function WebFilterToolbar({
  web,
  filters,
  loading,
  onChangeFilters,
  onResetFilters,
}: {
  web: WebAnalyticsResponse;
  filters: WebAnalyticsFilters;
  loading?: boolean;
  onChangeFilters: (next: WebAnalyticsFilters) => void;
  onResetFilters: () => void;
}) {
  const activeCount = countActiveDimensionFilters(filters);
  const [panelOpen, setPanelOpen] = useState(false);
  const [draft, setDraft] = useState<Record<FilterFieldKey, string>>(() => ({
    path: filters.path ?? "",
    referrer: filters.referrer ?? "",
    country: filters.country ?? "",
    region: filters.region ?? "",
    city: filters.city ?? "",
    device: filters.device ?? "",
    browser: filters.browser ?? "",
    os: filters.os ?? "",
    language: filters.language ?? "",
    utmSource: filters.utmSource ?? "",
    utmMedium: filters.utmMedium ?? "",
    utmCampaign: filters.utmCampaign ?? "",
    event: filters.event ?? "",
    hostname: filters.hostname ?? "",
  }));

  const currentRange: WebAnalyticsRangePreset =
    filters.range ??
    (filters.days === "1"
      ? "24h"
      : filters.days === "7"
        ? "7d"
        : filters.days === "90"
          ? "90d"
          : "30d");

  const compareEnabled = filters.compare !== "none";
  const [customFrom, setCustomFrom] = useState(
    filters.startAt?.slice(0, 10) || isoDateDaysAgo(14),
  );
  const [customTo, setCustomTo] = useState(
    filters.endAt?.slice(0, 10) || isoDateDaysAgo(0),
  );

  // Sync draft when an external chip/click changes filters
  const syncedSignature = FILTER_KEYS.map((k) => filters[k] ?? "").join("|");
  const [lastSignature, setLastSignature] = useState(syncedSignature);
  if (syncedSignature !== lastSignature) {
    setLastSignature(syncedSignature);
    setDraft({
      path: filters.path ?? "",
      referrer: filters.referrer ?? "",
      country: filters.country ?? "",
      region: filters.region ?? "",
      city: filters.city ?? "",
      device: filters.device ?? "",
      browser: filters.browser ?? "",
      os: filters.os ?? "",
      language: filters.language ?? "",
      utmSource: filters.utmSource ?? "",
      utmMedium: filters.utmMedium ?? "",
      utmCampaign: filters.utmCampaign ?? "",
      event: filters.event ?? "",
      hostname: filters.hostname ?? "",
    });
  }

  function handleRangeChange(value: string) {
    if (!value) return;
    const preset = value as WebAnalyticsRangePreset;
    if (preset === "custom") {
      onChangeFilters({
        ...filters,
        range: "custom",
        days: undefined,
        startAt: customFrom,
        endAt: customTo,
      });
      return;
    }
    const mappedDays =
      preset === "24h" ? "1" : preset === "7d" ? "7" : preset === "90d" ? "90" : "30";
    onChangeFilters({
      ...filters,
      range: preset,
      days: mappedDays,
      startAt: undefined,
      endAt: undefined,
    });
  }

  function applyCustomDates() {
    if (!customFrom || !customTo || customFrom > customTo) return;
    onChangeFilters({
      ...filters,
      range: "custom",
      days: undefined,
      startAt: customFrom,
      endAt: customTo,
    });
  }

  function handleSubmitFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next: WebAnalyticsFilters = {
      range: filters.range,
      days: filters.days,
      startAt: filters.startAt,
      endAt: filters.endAt,
      compare: filters.compare,
      timezone: filters.timezone,
    };
    for (const key of FILTER_KEYS) {
      const val = draft[key].trim();
      if (val) next[key] = key === "country" ? val.toUpperCase() : val;
    }
    onChangeFilters(next);
  }

  function removeFilter(key: FilterFieldKey) {
    const next = { ...filters };
    delete next[key];
    onChangeFilters(next);
  }

  const activeEntries = FILTER_KEYS.filter((k) => Boolean(filters[k])).map((key) => ({
    key,
    value: filters[key]!,
  }));

  const pageOptions = web.topPages.map((i) => i.label);
  const referrerOptions = web.referrers.map((i) => i.label);
  const countryOptions = web.countries.map((i) => i.label);
  const browserOptions = (web.browsers ?? []).map((i) => i.label);
  const osOptions = (web.operatingSystems ?? []).map((i) => i.label);
  const eventOptions = (web.events ?? []).map((i) => i.label);
  const regionOptions = (web.regions ?? []).map((i) => i.label);
  const cityOptions = (web.cities ?? []).map((i) => i.label);
  const languageOptions = (web.languages ?? []).map((i) => i.label);
  const hostnameOptions = (web.hostnames ?? []).map((i) => i.label);
  const utmSourceOptions = (web.utmSources ?? []).map((i) => i.label);
  const utmMediumOptions = (web.utmMediums ?? []).map((i) => i.label);
  const utmCampaignOptions = (web.utmCampaigns ?? []).map((i) => i.label);

  return (
    <Card className="min-w-0">
      <CardContent className="flex flex-col gap-3.5 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <ToggleGroup
              type="single"
              variant="outline"
              value={currentRange}
              aria-label="Rango de fechas de Umami"
              onValueChange={handleRangeChange}
              className="flex-wrap"
            >
              {(["24h", "7d", "30d", "90d", "custom"] as const).map((preset) => (
                <ToggleGroupItem
                  key={preset}
                  value={preset}
                  size="sm"
                  className="h-8 px-2.5 text-xs"
                >
                  {RANGE_LABELS[preset]}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>

            <div className="flex items-center gap-2 rounded-md border border-border bg-secondary/35 px-2.5 py-1.5">
              <Switch
                id="umami-compare-switch"
                aria-label="Comparar con el periodo anterior"
                checked={compareEnabled}
                onCheckedChange={(checked) =>
                  onChangeFilters({
                    ...filters,
                    compare: checked ? "prev" : "none",
                  })
                }
              />
              <Label htmlFor="umami-compare-switch" className="cursor-pointer text-xs font-normal text-foreground">
                Comparar periodo anterior
              </Label>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={panelOpen || activeCount > 0 ? "secondary" : "outline"}
              size="sm"
              aria-expanded={panelOpen}
              aria-controls="umami-filters-panel"
              onClick={() => setPanelOpen((v) => !v)}
              className="h-8 text-xs"
            >
              <SlidersHorizontal aria-hidden="true" data-icon="inline-start" />
              Filtros Umami
              {activeCount > 0 ? (
                <Badge variant="default" className="ml-1 h-4 min-w-4 px-1 font-mono text-[10px] tabular-nums">
                  {activeCount}
                </Badge>
              ) : null}
            </Button>

            {activeCount > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onResetFilters}
                className="h-8 text-xs text-muted-foreground"
              >
                <RotateCcw aria-hidden="true" data-icon="inline-start" />
                Limpiar filtros
              </Button>
            ) : null}
          </div>
        </div>

        {currentRange === "custom" ? (
          <div className="flex flex-wrap items-end gap-2.5 rounded-lg border border-border bg-secondary/25 p-3">
            <div className="flex flex-col gap-1">
              <Label htmlFor="umami-date-from" className="text-xs">
                Desde
              </Label>
              <Input
                id="umami-date-from"
                type="date"
                value={customFrom}
                max={customTo || undefined}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="h-8 w-38 text-xs"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="umami-date-to" className="text-xs">
                Hasta
              </Label>
              <Input
                id="umami-date-to"
                type="date"
                value={customTo}
                min={customFrom || undefined}
                onChange={(e) => setCustomTo(e.target.value)}
                className="h-8 w-38 text-xs"
              />
            </div>
            <Button
              type="button"
              size="sm"
              className="h-8 text-xs"
              disabled={!customFrom || !customTo || customFrom > customTo || loading}
              onClick={applyCustomDates}
            >
              Aplicar rango
            </Button>
          </div>
        ) : null}

        {activeEntries.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5" aria-label="Filtros activos">
            {activeEntries.map(({ key, value }) => (
              <Badge
                key={key}
                variant="secondary"
                className="gap-1.5 py-1 pl-2.5 pr-1 text-xs font-normal"
              >
                <span className="text-muted-foreground">{FILTER_LABELS[key]}:</span>
                <span className="font-medium text-foreground">{formatFilterChipValue(key, value)}</span>
                <button
                  type="button"
                  aria-label={`Quitar filtro ${FILTER_LABELS[key]}`}
                  onClick={() => removeFilter(key)}
                  className="inline-flex size-4 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X aria-hidden="true" className="size-3" />
                </button>
              </Badge>
            ))}
          </div>
        ) : null}

        {panelOpen ? (
          <form
            id="umami-filters-panel"
            onSubmit={handleSubmitFilters}
            className="flex flex-col gap-4 rounded-lg border border-border bg-secondary/20 p-3.5"
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="flex flex-col gap-1">
                <Label htmlFor="umami-filter-path" className="text-xs">
                  URL / página
                </Label>
                <Input
                  id="umami-filter-path"
                  list="umami-opt-path"
                  placeholder="/#carta"
                  value={draft.path}
                  onChange={(e) => setDraft((d) => ({ ...d, path: e.target.value }))}
                  className="h-9 text-xs font-mono"
                />
                <datalist id="umami-opt-path">
                  {pageOptions.map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>
              </div>

              <div className="flex flex-col gap-1">
                <Label htmlFor="umami-filter-referrer" className="text-xs">
                  Referente
                </Label>
                <Input
                  id="umami-filter-referrer"
                  list="umami-opt-referrer"
                  placeholder="instagram.com"
                  value={draft.referrer}
                  onChange={(e) => setDraft((d) => ({ ...d, referrer: e.target.value }))}
                  className="h-9 text-xs"
                />
                <datalist id="umami-opt-referrer">
                  {referrerOptions.map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>
              </div>

              <div className="flex flex-col gap-1">
                <Label htmlFor="umami-filter-hostname" className="text-xs">
                  Hostname
                </Label>
                <Input
                  id="umami-filter-hostname"
                  list="umami-opt-hostname"
                  placeholder="fuocolento.example"
                  value={draft.hostname}
                  onChange={(e) => setDraft((d) => ({ ...d, hostname: e.target.value }))}
                  className="h-9 text-xs font-mono"
                />
                <datalist id="umami-opt-hostname">
                  {hostnameOptions.map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>
              </div>

              <div className="flex flex-col gap-1">
                <Label htmlFor="umami-filter-event" className="text-xs">
                  Evento
                </Label>
                <Input
                  id="umami-filter-event"
                  list="umami-opt-event"
                  placeholder="click_reservar"
                  value={draft.event}
                  onChange={(e) => setDraft((d) => ({ ...d, event: e.target.value }))}
                  className="h-9 text-xs font-mono"
                />
                <datalist id="umami-opt-event">
                  {eventOptions.map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="flex flex-col gap-1">
                <Label htmlFor="umami-filter-country" className="text-xs">
                  País (código ISO)
                </Label>
                <Input
                  id="umami-filter-country"
                  list="umami-opt-country"
                  placeholder="ES, IT, FR…"
                  value={draft.country}
                  onChange={(e) => setDraft((d) => ({ ...d, country: e.target.value }))}
                  className="h-9 text-xs uppercase"
                />
                <datalist id="umami-opt-country">
                  {countryOptions.map((opt) => (
                    <option key={opt} value={opt}>
                      {formatCountryLabel(opt)}
                    </option>
                  ))}
                </datalist>
              </div>

              <div className="flex flex-col gap-1">
                <Label htmlFor="umami-filter-region" className="text-xs">
                  Región
                </Label>
                <Input
                  id="umami-filter-region"
                  list="umami-opt-region"
                  placeholder="Campania, Valencia…"
                  value={draft.region}
                  onChange={(e) => setDraft((d) => ({ ...d, region: e.target.value }))}
                  className="h-9 text-xs"
                />
                <datalist id="umami-opt-region">
                  {regionOptions.map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>
              </div>

              <div className="flex flex-col gap-1">
                <Label htmlFor="umami-filter-city" className="text-xs">
                  Ciudad
                </Label>
                <Input
                  id="umami-filter-city"
                  list="umami-opt-city"
                  placeholder="Nápoles, Valencia…"
                  value={draft.city}
                  onChange={(e) => setDraft((d) => ({ ...d, city: e.target.value }))}
                  className="h-9 text-xs"
                />
                <datalist id="umami-opt-city">
                  {cityOptions.map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>
              </div>

              <div className="flex flex-col gap-1">
                <Label htmlFor="umami-filter-language" className="text-xs">
                  Idioma
                </Label>
                <Input
                  id="umami-filter-language"
                  list="umami-opt-language"
                  placeholder="es-ES, it-IT…"
                  value={draft.language}
                  onChange={(e) => setDraft((d) => ({ ...d, language: e.target.value }))}
                  className="h-9 text-xs font-mono"
                />
                <datalist id="umami-opt-language">
                  {languageOptions.map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="flex flex-col gap-1">
                <Label htmlFor="umami-filter-device" className="text-xs">
                  Dispositivo
                </Label>
                <select
                  id="umami-filter-device"
                  className={nativeSelectClass}
                  value={draft.device}
                  onChange={(e) => {
                    const value = e.target.value;
                    setDraft((d) => ({ ...d, device: value }));
                  }}
                >
                  <option value="">Todos los dispositivos</option>
                  <option value="mobile">Móvil</option>
                  <option value="desktop">Ordenador</option>
                  <option value="tablet">Tablet</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <Label htmlFor="umami-filter-browser" className="text-xs">
                  Navegador
                </Label>
                <Input
                  id="umami-filter-browser"
                  list="umami-opt-browser"
                  placeholder="Chrome, Safari, Firefox…"
                  value={draft.browser}
                  onChange={(e) => setDraft((d) => ({ ...d, browser: e.target.value }))}
                  className="h-9 text-xs"
                />
                <datalist id="umami-opt-browser">
                  {browserOptions.map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>
              </div>

              <div className="flex flex-col gap-1">
                <Label htmlFor="umami-filter-os" className="text-xs">
                  Sistema operativo (SO)
                </Label>
                <Input
                  id="umami-filter-os"
                  list="umami-opt-os"
                  placeholder="iOS, Android, macOS, Windows…"
                  value={draft.os}
                  onChange={(e) => setDraft((d) => ({ ...d, os: e.target.value }))}
                  className="h-9 text-xs"
                />
                <datalist id="umami-opt-os">
                  {osOptions.map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1">
                <Label htmlFor="umami-filter-utm-source" className="text-xs">
                  UTM Source
                </Label>
                <Input
                  id="umami-filter-utm-source"
                  list="umami-opt-utm-source"
                  placeholder="instagram, tiktok, google…"
                  value={draft.utmSource}
                  onChange={(e) => setDraft((d) => ({ ...d, utmSource: e.target.value }))}
                  className="h-9 text-xs"
                />
                <datalist id="umami-opt-utm-source">
                  {utmSourceOptions.map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>
              </div>

              <div className="flex flex-col gap-1">
                <Label htmlFor="umami-filter-utm-medium" className="text-xs">
                  UTM Medium
                </Label>
                <Input
                  id="umami-filter-utm-medium"
                  list="umami-opt-utm-medium"
                  placeholder="social, organic, email…"
                  value={draft.utmMedium}
                  onChange={(e) => setDraft((d) => ({ ...d, utmMedium: e.target.value }))}
                  className="h-9 text-xs"
                />
                <datalist id="umami-opt-utm-medium">
                  {utmMediumOptions.map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>
              </div>

              <div className="flex flex-col gap-1">
                <Label htmlFor="umami-filter-utm-campaign" className="text-xs">
                  UTM Campaign
                </Label>
                <Input
                  id="umami-filter-utm-campaign"
                  list="umami-opt-utm-campaign"
                  placeholder="dal-banco-al-forno…"
                  value={draft.utmCampaign}
                  onChange={(e) => setDraft((d) => ({ ...d, utmCampaign: e.target.value }))}
                  className="h-9 text-xs"
                />
                <datalist id="umami-opt-utm-campaign">
                  {utmCampaignOptions.map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-[11px] text-muted-foreground">
                También puedes pulsar cualquier fila en los bloques de métricas para filtrar al instante.
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={onResetFilters}
                >
                  Restablecer
                </Button>
                <Button type="submit" size="sm" className="h-8 text-xs" disabled={loading}>
                  Aplicar filtros
                </Button>
              </div>
            </div>
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function WebAnalyticsTab({
  web,
  filters,
  loading,
  isMock,
  onChangeFilters,
  onResetFilters,
}: {
  web: WebAnalyticsResponse;
  filters?: WebAnalyticsFilters;
  loading?: boolean;
  isMock: boolean;
  onChangeFilters?: (next: WebAnalyticsFilters) => void;
  onResetFilters?: () => void;
}) {
  const [metricView, setMetricView] = useState<MetricViewKey>("all");
  const effectiveFilters = filters ?? {};
  const activeFilterCount = countActiveDimensionFilters(effectiveFilters);

  const handleToggleDimension = (key: FilterFieldKey, value: string) => {
    if (!onChangeFilters) return;
    const current = effectiveFilters[key];
    const next = { ...effectiveFilters };
    if (current && current.toLowerCase() === value.toLowerCase()) {
      delete next[key];
    } else {
      next[key] = value;
    }
    onChangeFilters(next);
  };

  if (web.status === "disconnected") {
    return (
      <EmptyStateCard
        icon={Globe}
        title="Analítica web (Umami) sin conectar"
        description="Activa Umami Cloud o conecta tu propia instancia desde el estudio web. El sitio Astro incorporará el seguimiento de visitas sin cookies."
        action={
          <Button size="sm" asChild>
            <Link href="/app/website?tab=umami">
              <Settings2 aria-hidden="true" data-icon="inline-start" />
              Configurar Umami en el estudio web
            </Link>
          </Button>
        }
      />
    );
  }

  if (web.status === "error") {
    return (
      <Card>
        <CardHeader>
          <CardTitle as="h2" className="text-base font-semibold">
            No se pudieron leer las estadísticas de Umami
          </CardTitle>
          <CardDescription>
            Fuente · Umami{web.siteId ? ` · Sitio ${web.siteId}` : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Alert variant="destructive" className="border-destructive/30 bg-destructive-soft/70 py-2.5">
            <AlertCircle aria-hidden="true" />
            <AlertDescription className="text-xs text-destructive">
              {web.reason ? trafficMessages[web.reason] : "Umami no respondió correctamente."}
            </AlertDescription>
          </Alert>
          <div>
            <Button variant="outline" size="sm" asChild>
              <Link href="/app/website?tab=umami">Revisar configuración en el estudio web</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (web.status === "empty" || !web.metrics) {
    return (
      <PageBody>
        {onChangeFilters && onResetFilters ? (
          <WebFilterToolbar
            web={web}
            filters={effectiveFilters}
            loading={loading}
            onChangeFilters={onChangeFilters}
            onResetFilters={onResetFilters}
          />
        ) : null}
        <EmptyStateCard
          icon={Globe}
          title={
            activeFilterCount > 0
              ? "Sin visitas para los filtros seleccionados"
              : "Umami conectado, sin visitas en este periodo"
          }
          description={
            activeFilterCount > 0
              ? "Ninguna visita coincide con la combinación actual de filtros de Umami. Ajusta o limpia los filtros para ver el tráfico completo."
              : "El sitio está vinculado correctamente, pero todavía no se han registrado visitas en el rango seleccionado."
          }
          action={
            activeFilterCount > 0 && onResetFilters ? (
              <Button variant="outline" size="sm" onClick={onResetFilters}>
                <RotateCcw aria-hidden="true" data-icon="inline-start" />
                Limpiar filtros
              </Button>
            ) : (
              <Button variant="outline" size="sm" asChild>
                <Link href="/app/website?tab=umami">Abrir Estudio web</Link>
              </Button>
            )
          }
        />
      </PageBody>
    );
  }

  const m = web.metrics;
  const compareActive = web.compareEnabled !== false && effectiveFilters.compare !== "none";
  const prev = compareActive ? web.previous : undefined;
  const kpis = [
    { icon: Users, label: "Visitantes", value: numberLabel(m.visitors), delta: deltaText(m.visitors, prev?.visitors) },
    { icon: MousePointerClick, label: "Visitas", value: numberLabel(m.visits), delta: deltaText(m.visits, prev?.visits) },
    { icon: Eye, label: "Páginas vistas", value: numberLabel(m.pageviews), delta: deltaText(m.pageviews, prev?.pageviews) },
    { icon: TrendingDown, label: "Rebote", value: `${m.bounceRate} %`, delta: deltaText(m.bounceRate, prev?.bounceRate, true) },
    { icon: Clock3, label: "Duración media", value: formatDurationLabel(m.avgDurationSec), delta: deltaText(m.avgDurationSec, prev?.avgDurationSec) },
  ];

  const unit = web.unit ?? "day";
  const showTraffic = metricView === "all" || metricView === "traffic";
  const showAudience = metricView === "all" || metricView === "audience";
  const gridColsClass =
    metricView === "all"
      ? "grid gap-6 @2xl:grid-cols-2 @7xl:grid-cols-4"
      : metricView === "traffic"
        ? "grid gap-6 @2xl:grid-cols-3"
        : "grid gap-6 @2xl:grid-cols-2 @7xl:grid-cols-4";

  return (
    <PageBody>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-2">
          <ToneBadge tone="success" dot>
            Umami {web.mode === "self_hosted" ? "autoalojado" : "Cloud"}
          </ToneBadge>
          {web.activeVisitors !== undefined ? (
            <Badge
              variant="outline"
              className="gap-1.5 border-success/35 bg-success-soft/70 font-mono text-[11px] font-medium tabular-nums text-foreground"
              aria-label={`${web.activeVisitors} ${web.activeVisitors === 1 ? "visitante activo" : "visitantes activos"} en tiempo real`}
            >
              <Radio aria-hidden="true" className="size-3 text-success" />
              {numberLabel(web.activeVisitors)} {web.activeVisitors === 1 ? "activo ahora" : "activos ahora"}
            </Badge>
          ) : null}
          {isMock || web.isExample ? <ToneBadge tone="warning">Ejemplo</ToneBadge> : null}
          {web.siteId ? (
            <span translate="no" className="font-mono text-[11px]">
              ID {web.siteId}
            </span>
          ) : null}
        </div>
        <Button variant="outline" size="xs" asChild>
          <Link href="/app/website?tab=umami">Gestionar en el estudio web</Link>
        </Button>
      </div>

      {onChangeFilters && onResetFilters ? (
        <WebFilterToolbar
          web={web}
          filters={effectiveFilters}
          loading={loading}
          onChangeFilters={onChangeFilters}
          onResetFilters={onResetFilters}
        />
      ) : null}

      <dl className="workspace-stagger grid grid-cols-2 gap-4 @3xl:grid-cols-3 @5xl:grid-cols-5">
        {kpis.map((item, idx) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              className={cn(
                "flex flex-col gap-1.5 rounded-xl border border-border bg-card p-4 shadow-panel",
                idx === 4 && "col-span-2 @3xl:col-span-1",
              )}
            >
              <dt className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <Icon aria-hidden="true" className="size-3.5 text-primary" />
                {item.label}
              </dt>
              <dd className="font-mono text-2xl font-semibold tabular-nums text-foreground">
                {item.value}
              </dd>
              <dd>
                {item.delta ? (
                  <span
                    className={
                      item.delta.tone === "good"
                        ? "font-mono text-[11px] font-medium tabular-nums text-success"
                        : item.delta.tone === "bad"
                          ? "font-mono text-[11px] font-medium tabular-nums text-destructive"
                          : "font-mono text-[11px] tabular-nums text-muted-foreground"
                    }
                  >
                    {item.delta.label}
                  </span>
                ) : (
                  <span className="text-[11px] text-muted-foreground">
                    {compareActive ? "Sin periodo previo" : "Comparación desactivada"}
                  </span>
                )}
              </dd>
            </div>
          );
        })}
      </dl>

      <Card className="min-w-0">
        <CardHeader>
          <CardTitle as="h2" className="flex items-center gap-2 text-base font-semibold">
            <Activity aria-hidden="true" className="size-4 shrink-0 text-primary" />
            {unit === "hour" ? "Tráfico web por hora" : "Tráfico web diario"}
          </CardTitle>
          <CardDescription>
            {unit === "hour"
              ? "Páginas vistas y visitantes en las últimas 24 horas (Umami)."
              : `Páginas vistas y visitantes únicos en los últimos ${web.period.days} días (Umami).`}
            {compareActive && web.previousTimeseries?.length
              ? " Incluye línea discontinua del periodo anterior."
              : ""}
          </CardDescription>
        </CardHeader>
        <CardContent className="min-w-0">
          {web.timeseries.length > 0 ? (
            <WebTrafficChart
              data={web.timeseries}
              previousData={compareActive ? web.previousTimeseries : undefined}
              unit={unit}
            />
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Sin serie temporal disponible para este periodo.
            </p>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-foreground">Vistas de métricas</h2>
          <ToggleGroup
            type="single"
            variant="outline"
            value={metricView}
            aria-label="Vistas de métricas de Umami"
            onValueChange={(value) => {
              if (value) setMetricView(value as MetricViewKey);
            }}
            className="flex-wrap"
          >
            {METRIC_VIEWS.map((view) => (
              <ToggleGroupItem key={view.key} value={view.key} size="sm" className="h-8 px-2.5 text-xs">
                {view.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>

        <div className={gridColsClass}>
          {showTraffic ? (
            <DimensionListCard
              icon={FileText}
              title="Páginas principales"
              description="Rutas con mayor volumen de visitas."
              items={web.topPages}
              emptyLabel="Sin desglose de páginas en este periodo."
              filterKey="path"
              activeValue={effectiveFilters.path}
              onToggleFilter={handleToggleDimension}
            />
          ) : null}
          {showTraffic ? (
            <DimensionListCard
              icon={Compass}
              title="Referentes"
              description="Orígenes desde los que llegan tus visitantes."
              items={web.referrers}
              emptyLabel="Sin referentes registrados en este periodo."
              filterKey="referrer"
              activeValue={effectiveFilters.referrer}
              onToggleFilter={handleToggleDimension}
            />
          ) : null}
          {showAudience ? (
            <DimensionListCard
              icon={MapPin}
              title="Países"
              description="Distribución geográfica del tráfico."
              items={web.countries}
              emptyLabel="Sin datos de países en este periodo."
              filterKey="country"
              activeValue={effectiveFilters.country}
              formatLabel={formatCountryLabel}
              onToggleFilter={handleToggleDimension}
            />
          ) : null}
          {showAudience ? (
            <DimensionListCard
              icon={Laptop}
              title="Dispositivos"
              description="Móvil, ordenador y tablet."
              items={web.devices}
              emptyLabel="Sin datos de dispositivos en este periodo."
              filterKey="device"
              activeValue={effectiveFilters.device}
              formatLabel={formatDeviceLabel}
              onToggleFilter={handleToggleDimension}
            />
          ) : null}
          {showAudience ? (
            <DimensionListCard
              icon={AppWindow}
              title="Navegadores"
              description="Navegadores utilizados por las visitas."
              items={web.browsers ?? []}
              emptyLabel="Sin datos de navegadores en este periodo."
              filterKey="browser"
              activeValue={effectiveFilters.browser}
              onToggleFilter={handleToggleDimension}
            />
          ) : null}
          {showAudience ? (
            <DimensionListCard
              icon={Cpu}
              title="Sistemas operativos"
              description="SO de móviles y equipos de escritorio."
              items={web.operatingSystems ?? []}
              emptyLabel="Sin datos de sistemas operativos en este periodo."
              filterKey="os"
              activeValue={effectiveFilters.os}
              onToggleFilter={handleToggleDimension}
            />
          ) : null}
          {showTraffic ? (
            <DimensionListCard
              icon={Sparkles}
              title="Eventos"
              description="Eventos personalizados registrados en Umami."
              items={web.events ?? []}
              emptyLabel="Sin eventos personalizados en este periodo."
              filterKey="event"
              activeValue={effectiveFilters.event}
              onToggleFilter={handleToggleDimension}
            />
          ) : null}
        </div>
      </div>
    </PageBody>
  );
}
