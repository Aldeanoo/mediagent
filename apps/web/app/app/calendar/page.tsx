"use client";

import { Suspense, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import Link from "next/link";
import {
  CalendarCheck2,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  Clock3,
  GripVertical,
  Link2,
  List,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Platform, type Calendar, type ContentItem } from "@mos/schemas";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { EmptyStateCard, EntityStatusBadge, ErrorBanner, LoadingSkeleton } from "@/components/studio/ui-primitives";
import { PageBody, PageHeader } from "@/components/workspace/page-layout";
import {
  PageSubnav,
  PageSubview,
  usePageTabs,
  type PageTabList,
} from "@/components/workspace/page-subnav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { api, ApiClientError } from "@/lib/api";
import {
  dateAtOffset,
  dateKey,
  dateRange,
  EventFields,
  localDateTime,
  readLocalEvents,
  timeKey,
  writeLocalEvent,
  type LocalEvent,
} from "@/lib/calendar-events";
import { CALENDAR_STATUS_LABELS, cn, PLATFORM_LABELS } from "@/lib/utils";

const weekdays = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const fullDay = new Intl.DateTimeFormat("es", { dateStyle: "full" });
const shortDay = new Intl.DateTimeFormat("es", { day: "numeric", month: "short" });
const weekdayShort = new Intl.DateTimeFormat("es", { weekday: "short" });
const monthFormatter = new Intl.DateTimeFormat("es", { month: "long", year: "numeric" });
const selectClass =
  "h-9 min-w-0 w-full rounded-md border border-input bg-card px-2.5 text-sm text-foreground shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const filterSelectClass =
  "h-8 rounded-md border border-input bg-card px-2.5 text-xs text-foreground shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const CALENDAR_TABS = [
  { id: "month", label: "Mes", icon: CalendarDays },
  { id: "week", label: "Semana", icon: CalendarRange },
  { id: "agenda", label: "Agenda", icon: List },
] as const satisfies PageTabList<string>;

type EventStatus = keyof typeof CALENDAR_STATUS_LABELS;
type EventItem = EventFields & { key: string; position?: number };
type Editor = { day: string; event?: EventItem };

const PLATFORM_STYLES: Record<string, { dot: string; card: string; short: string }> = {
  instagram: {
    dot: "bg-chart-1",
    card: "bg-primary-soft/65 border-primary/30 hover:bg-primary-soft",
    short: "IG",
  },
  tiktok: {
    dot: "bg-chart-5",
    card: "bg-[color-mix(in_srgb,var(--chart-5)_14%,var(--card))] border-[color-mix(in_srgb,var(--chart-5)_42%,var(--border))] hover:bg-[color-mix(in_srgb,var(--chart-5)_22%,var(--card))]",
    short: "TT",
  },
  youtube: {
    dot: "bg-destructive",
    card: "bg-destructive-soft/65 border-destructive/30 hover:bg-destructive-soft",
    short: "YT",
  },
  facebook: {
    dot: "bg-chart-4",
    card: "bg-[color-mix(in_srgb,var(--chart-4)_16%,var(--card))] border-[color-mix(in_srgb,var(--chart-4)_45%,var(--border))] hover:bg-[color-mix(in_srgb,var(--chart-4)_24%,var(--card))]",
    short: "FB",
  },
  google_business: {
    dot: "bg-success",
    card: "bg-success-soft/75 border-success/35 hover:bg-success-soft",
    short: "GBP",
  },
  website: {
    dot: "bg-warning",
    card: "bg-warning-soft/75 border-warning/35 hover:bg-warning-soft",
    short: "Web",
  },
  other: {
    dot: "bg-muted-foreground",
    card: "bg-secondary/75 border-border hover:bg-secondary",
    short: "Otro",
  },
};

const LEGEND_PLATFORMS = ["instagram", "tiktok", "youtube", "facebook", "website", "google_business"] as const;

function StatusGlyph({ status, className }: { status: string; className?: string }) {
  if (status === "published") {
    return <CheckCircle2 aria-hidden="true" className={cn("size-3 shrink-0 text-success", className)} />;
  }
  if (status === "confirmed") {
    return <CalendarCheck2 aria-hidden="true" className={cn("size-3 shrink-0 text-primary", className)} />;
  }
  return <CircleDashed aria-hidden="true" className={cn("size-3 shrink-0 text-muted-foreground", className)} />;
}

export default function CalendarPage() {
  const { activeBusinessId } = useWorkspace();
  return activeBusinessId ? (
    <Suspense fallback={<LoadingSkeleton rows={3} />}>
      <BusinessCalendar key={activeBusinessId} businessId={activeBusinessId} />
    </Suspense>
  ) : (
    <PageBody>
      <PageHeader title="Calendario" icon={CalendarDays} />
      <EmptyStateCard
        icon={CalendarDays}
        title="Sin negocio seleccionado"
        description="Selecciona un negocio para abrir su calendario."
      />
    </PageBody>
  );
}

function BusinessCalendar({ businessId }: { businessId: string }) {
  const nav = usePageTabs(CALENDAR_TABS);
  const view = nav.active;
  const [calendar, setCalendar] = useState<Calendar | null>(null);
  const [local, setLocal] = useState<LocalEvent[]>([]);
  const [contents, setContents] = useState<ContentItem[]>();
  const [contentError, setContentError] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [writeError, setWriteError] = useState("");
  const [reload, setReload] = useState(0);
  const [cursor, setCursor] = useState(() => new Date());
  const [platformFilter, setPlatformFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(false);
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [dragOverDay, setDragOverDay] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const lock = useRef(false);
  const focusOrigin = useRef<HTMLElement | null>(null);
  const fallbackFocus = useRef<HTMLButtonElement>(null);
  const dayButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const dragging = draggingKey !== null;

  useEffect(() => {
    let active = true;
    void api.getCalendar(businessId).then(
      (value) => {
        if (!active) return;
        setCalendar(value);
        setLoadError("");
      },
      () => {
        if (active) setLoadError("No se pudo cargar el calendario.");
      },
    );
    return () => {
      active = false;
    };
  }, [businessId, reload]);

  useEffect(() => {
    const loadLocal = () => setLocal(readLocalEvents(businessId));
    loadLocal();
    window.addEventListener("storage", loadLocal);
    return () => window.removeEventListener("storage", loadLocal);
  }, [businessId]);

  function openEditor(next: Editor, origin: HTMLElement | null) {
    focusOrigin.current = origin;
    setWriteError("");
    setEditor(next);
    if (!contents && !contentError) {
      void api
        .listCampaigns(businessId)
        .then((campaigns) => Promise.all(campaigns.map(({ id }) => api.getCampaign(id))))
        .then(
          (campaigns) => setContents(campaigns.flatMap((campaign) => campaign.contents)),
          () => setContentError(true),
        );
    }
  }

  const weekly = view === "week";
  const days = dateRange(cursor, weekly);
  const today = new Date();
  const todayKey = dateKey(today);

  const linked: EventItem[] = (calendar?.entries ?? []).map((entry, position) => ({
    ...entry,
    title: entry.note || entry.format,
    key: `linked-${position}`,
    position,
  }));

  const allItems = [...linked, ...local.map((event) => ({ ...event, key: event.id }))].sort((left, right) =>
    left.date.localeCompare(right.date),
  );

  const hasFilters = platformFilter !== "all" || statusFilter !== "all";
  const filteredItems = allItems.filter(
    (item) =>
      (platformFilter === "all" || item.platform === platformFilter) &&
      (statusFilter === "all" || item.status === statusFilter),
  );

  const grouped = new Map<string, EventItem[]>();
  for (const item of filteredItems) {
    const key = dateKey(new Date(item.date));
    const list = grouped.get(key);
    if (list) list.push(item);
    else grouped.set(key, [item]);
  }

  const visibleItems = days.flatMap((day) => grouped.get(dateKey(day)) ?? []);

  // Agenda groups: all days in current month with events (sorted chronologically)
  const agendaGroups = days
    .filter((day) => day.getMonth() === cursor.getMonth())
    .map((day) => {
      const key = dateKey(day);
      return { day, key, entries: grouped.get(key) ?? [] };
    })
    .filter((group) => group.entries.length > 0);

  async function save(fields: EventFields | null, original?: EventItem, movedNotice?: string) {
    if (!calendar || lock.current) return;
    lock.current = true;
    setBusy(true);
    setWriteError("");
    try {
      if (original?.position !== undefined || fields?.contentId) {
        const entries = [...calendar.entries];
        if (fields?.contentId) {
          const previous = original?.position === undefined ? undefined : entries[original.position];
          const next = {
            date: fields.date,
            contentId: fields.contentId,
            platform: fields.platform,
            status: fields.status,
            format: contents?.find(({ id }) => id === fields.contentId)?.kind ?? previous?.format ?? "publicación",
            note: fields.title,
          };
          if (original?.position === undefined) entries.push(next);
          else entries[original.position] = next;
        } else if (original?.position !== undefined) {
          entries.splice(original.position, 1);
        }
        setCalendar(await api.saveCalendar({ ...calendar, entries }));
        if (original && original.position === undefined) {
          setLocal(writeLocalEvent(businessId, original.key, null));
        }
      } else {
        setLocal(writeLocalEvent(businessId, original?.key ?? crypto.randomUUID(), fields));
      }
      const message = movedNotice ?? (fields ? "Evento guardado." : "Evento eliminado.");
      setAnnouncement(message);
      if (movedNotice) toast.success(movedNotice);
      setEditor(null);
    } catch (error) {
      const conflict = error instanceof ApiClientError && error.isVersionConflict;
      setWriteError(
        conflict
          ? "El calendario cambió. Vuelve a abrir el evento desde la vista actualizada."
          : "No se pudo guardar el cambio. Inténtalo de nuevo.",
      );
      if (conflict) {
        setEditor(null);
        setReload((value) => value + 1);
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function navigate(step: number) {
    setCursor(
      weekly ? dateAtOffset(cursor, step * 7) : new Date(cursor.getFullYear(), cursor.getMonth() + step, 1),
    );
  }

  function handleDayKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = index + 1;
    else if (event.key === "ArrowLeft") nextIndex = index - 1;
    else if (event.key === "ArrowDown" && !weekly) nextIndex = index + 7;
    else if (event.key === "ArrowUp" && !weekly) nextIndex = index - 7;
    else if (event.key === "Home") nextIndex = index - (index % 7);
    else if (event.key === "End") nextIndex = Math.min(days.length - 1, index - (index % 7) + 6);
    else if (event.key === "PageUp") {
      event.preventDefault();
      navigate(-1);
      return;
    } else if (event.key === "PageDown") {
      event.preventDefault();
      navigate(1);
      return;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    if (nextIndex < 0) {
      navigate(-1);
      return;
    }
    if (nextIndex >= days.length) {
      navigate(1);
      return;
    }
    const targetDay = days[nextIndex];
    if (targetDay) {
      dayButtonRefs.current.get(dateKey(targetDay))?.focus();
    }
  }

  function resetFilters() {
    setPlatformFilter("all");
    setStatusFilter("all");
  }

  const periodHeading = weekly
    ? `${shortDay.format(days[0]!)} – ${shortDay.format(days[6]!)} · ${cursor.getFullYear()}`
    : monthFormatter.format(cursor);

  const visibleCount = view === "agenda" ? agendaGroups.reduce((sum, g) => sum + g.entries.length, 0) : visibleItems.length;

  return (
    <PageBody className="workspace-view-enter">
      <PageSubnav nav={nav} label="Vistas del calendario" />

      <PageHeader
        title="Calendario"
        icon={CalendarDays}
        description="Planifica publicaciones por red social, arrastra eventos entre fechas o revisa la agenda cronológica."
        actions={
          <Button
            type="button"
            size="sm"
            disabled={!calendar || busy}
            onClick={(event) => openEditor({ day: todayKey }, event.currentTarget)}
          >
            <Plus aria-hidden="true" data-icon="inline-start" />
            Nuevo evento
          </Button>
        }
      />

      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
      {writeError && !editor ? <ErrorBanner message={writeError} /> : null}

      <PageSubview key={view} nav={nav} id={view} className="workspace-view-enter flex flex-col gap-(--page-gap)">
        {loadError ? (
          <ErrorBanner message={loadError} onRetry={() => setReload((value) => value + 1)} />
        ) : !calendar ? (
          <LoadingSkeleton rows={3} />
        ) : (
          <>
            <Card className="min-w-0 gap-0 overflow-hidden py-0">
              <CardHeader className="flex flex-col gap-3 border-b px-3 py-3 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="flex items-center gap-1">
                    <Button
                      ref={fallbackFocus}
                      variant="outline"
                      size="icon-sm"
                      aria-label={weekly ? "Semana anterior" : "Mes anterior"}
                      onClick={() => navigate(-1)}
                    >
                      <ChevronLeft aria-hidden="true" />
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 px-2.5 text-xs"
                      onClick={() => setCursor(new Date())}
                    >
                      Hoy
                    </Button>
                    <Button
                      variant="outline"
                      size="icon-sm"
                      aria-label={weekly ? "Semana siguiente" : "Mes siguiente"}
                      onClick={() => navigate(1)}
                    >
                      <ChevronRight aria-hidden="true" />
                    </Button>
                  </div>

                  <CardTitle as="h2" className="text-base font-semibold first-letter:uppercase" aria-live="polite">
                    {periodHeading}
                  </CardTitle>

                  <Badge variant="secondary" className="font-mono text-[11px] font-normal tabular-nums">
                    {visibleCount} {visibleCount === 1 ? "evento" : "eventos"}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filtrar por red social"
                    className={filterSelectClass}
                    value={platformFilter}
                    onChange={(e) => setPlatformFilter(e.target.value)}
                  >
                    <option value="all">Todas las redes</option>
                    {Platform.options.map((platform) => (
                      <option key={platform} value={platform}>
                        {PLATFORM_LABELS[platform] ?? platform}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filtrar por estado"
                    className={filterSelectClass}
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                  >
                    <option value="all">Todos los estados</option>
                    {Object.entries(CALENDAR_STATUS_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>

                  {hasFilters ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 px-2 text-xs text-muted-foreground"
                      onClick={resetFilters}
                    >
                      <RotateCcw aria-hidden="true" data-icon="inline-start" />
                      Limpiar
                    </Button>
                  ) : null}
                </div>
              </CardHeader>

              <CardContent className="p-0">
                {view === "agenda" ? (
                  <div className="p-4 sm:p-5">
                    {agendaGroups.length === 0 ? (
                      <EmptyStateCard
                        icon={CalendarDays}
                        title={
                          hasFilters
                            ? "Ningún evento coincide con el filtro actual"
                            : "No hay publicaciones programadas este mes"
                        }
                        description={
                          hasFilters
                            ? "Prueba a cambiar la red social o el estado para ver el resto de eventos."
                            : "Programa tu primera publicación para organizar entregas, fechas y redes en un solo lugar."
                        }
                        action={
                          hasFilters ? (
                            <Button type="button" variant="outline" size="sm" onClick={resetFilters}>
                              <RotateCcw aria-hidden="true" data-icon="inline-start" />
                              Limpiar filtros
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              onClick={(event) => openEditor({ day: todayKey }, event.currentTarget)}
                            >
                              <Plus aria-hidden="true" data-icon="inline-start" />
                              Programar publicación
                            </Button>
                          )
                        }
                      />
                    ) : (
                      <div className="flex flex-col divide-y divide-border">
                        {agendaGroups.map(({ day, key, entries }) => {
                          const isToday = key === todayKey;
                          return (
                            <section
                              key={key}
                              aria-label={fullDay.format(day)}
                              className={cn(
                                "flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:gap-5",
                                isToday && "rounded-lg bg-primary-soft/45 px-3 -mx-3",
                              )}
                            >
                              <div className="flex shrink-0 items-center gap-2.5 sm:w-36 sm:flex-col sm:items-start sm:gap-1">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={cn(
                                      "flex size-8 items-center justify-center rounded-full font-mono text-sm font-semibold tabular-nums",
                                      isToday
                                        ? "bg-primary text-primary-foreground"
                                        : "bg-secondary text-foreground",
                                    )}
                                  >
                                    {day.getDate()}
                                  </span>
                                  <span className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                                    {weekdayShort.format(day)}
                                  </span>
                                  {isToday ? (
                                    <Badge variant="default" className="h-5 px-1.5 text-[10px]">
                                      Hoy
                                    </Badge>
                                  ) : null}
                                </div>
                                <span className="text-xs text-muted-foreground first-letter:uppercase">
                                  {shortDay.format(day)}
                                </span>
                              </div>

                              <div className="flex min-w-0 flex-1 flex-col gap-2">
                                {entries.map((item) => (
                                  <EventButton
                                    key={item.key}
                                    item={item}
                                    variant="agenda"
                                    disabled={busy}
                                    onOpen={(origin) => openEditor({ day: key, event: item }, origin)}
                                  />
                                ))}
                              </div>
                            </section>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <div
                      className="grid grid-cols-7 border-b bg-muted/50 text-center text-xs font-medium text-muted-foreground"
                      aria-hidden="true"
                    >
                      {weekly
                        ? days.map((day, idx) => {
                            const isToday = dateKey(day) === todayKey;
                            return (
                              <span
                                key={dateKey(day)}
                                className={cn(
                                  "flex flex-col items-center gap-0.5 py-2 sm:flex-row sm:justify-center sm:gap-1.5",
                                  isToday && "bg-primary-soft/70 text-primary font-semibold",
                                )}
                              >
                                <span>{weekdays[idx]}</span>
                                <span className="font-mono text-[11px] tabular-nums">{day.getDate()}</span>
                              </span>
                            );
                          })
                        : weekdays.map((day) => (
                            <span className="py-2" key={day}>
                              {day}
                            </span>
                          ))}
                    </div>

                    <div className={cn("grid grid-cols-7", dragging && "select-none")}>
                      {days.map((day, index) => {
                        const key = dateKey(day);
                        const entries = grouped.get(key) ?? [];
                        const isToday = key === todayKey;
                        const outsideMonth = !weekly && day.getMonth() !== cursor.getMonth();
                        const isDropTarget = dragging && dragOverDay === key;
                        const isLastCol = index % 7 === 6;

                        return (
                          <div
                            key={key}
                            className={cn(
                              "group relative isolate flex min-h-16 min-w-0 flex-col gap-1.5 border-b border-border p-1.5 transition-colors duration-150 @2xl:min-h-30 @2xl:p-2",
                              !isLastCol && "border-e",
                              weekly && "@2xl:min-h-72",
                              isToday
                                ? "bg-primary-soft/55 ring-1 ring-inset ring-primary/35"
                                : outsideMonth
                                  ? "bg-muted/35"
                                  : "bg-card",
                              isDropTarget && "bg-primary-soft ring-2 ring-inset ring-primary",
                            )}
                            onDragOver={(event) => {
                              if (dragging && !busy) {
                                event.preventDefault();
                                event.dataTransfer.dropEffect = "move";
                                if (dragOverDay !== key) setDragOverDay(key);
                              }
                            }}
                            onDragLeave={(event) => {
                              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                                setDragOverDay((current) => (current === key ? null : current));
                              }
                            }}
                            onDrop={(event) => {
                              if (!dragging || busy) return;
                              event.preventDefault();
                              setDraggingKey(null);
                              setDragOverDay(null);
                              const original = allItems.find(
                                (item) => item.key === event.dataTransfer.getData("text/plain"),
                              );
                              if (!original || dateKey(new Date(original.date)) === key) return;
                              const nextDate = localDateTime(key, timeKey(new Date(original.date)));
                              if (nextDate) {
                                void save(
                                  { ...original, date: nextDate },
                                  original,
                                  `«${original.title}» movido al ${shortDay.format(day)}.`,
                                );
                              } else {
                                setWriteError(
                                  "Esa hora no existe en el día elegido. Cambia la hora desde Editar evento.",
                                );
                              }
                            }}
                          >
                            <button
                              ref={(el) => {
                                if (el) dayButtonRefs.current.set(key, el);
                                else dayButtonRefs.current.delete(key);
                              }}
                              type="button"
                              className="absolute inset-0 z-0 rounded-xs transition-colors hover:bg-accent/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                              aria-label={`Crear evento el ${fullDay.format(day)}`}
                              aria-current={isToday ? "date" : undefined}
                              disabled={busy}
                              onKeyDown={(event) => handleDayKeyDown(event, index)}
                              onClick={(event) => openEditor({ day: key }, event.currentTarget)}
                            />

                            <div className="pointer-events-none relative z-10 flex items-center justify-between gap-1">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={cn(
                                    "flex size-6 items-center justify-center rounded-full font-mono text-xs font-medium tabular-nums",
                                    isToday
                                      ? "bg-primary font-semibold text-primary-foreground"
                                      : outsideMonth
                                        ? "text-muted-foreground"
                                        : "text-foreground",
                                  )}
                                >
                                  {day.getDate()}
                                </span>
                                {isToday ? (
                                  <span className="hidden rounded-full border border-primary/35 bg-card px-1.5 py-0.5 text-[10px] font-semibold text-primary @2xl:inline">
                                    Hoy
                                  </span>
                                ) : null}
                              </div>
                              <Plus
                                className="hidden size-3.5 text-primary opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 @2xl:block"
                                aria-hidden="true"
                              />
                            </div>

                            {isDropTarget ? (
                              <span className="pointer-events-none relative z-10 hidden rounded border border-dashed border-primary/60 bg-background/85 px-1.5 py-0.5 text-center text-[10px] font-medium text-primary @2xl:block">
                                Soltar aquí
                              </span>
                            ) : null}

                            {/* Compact mobile indicators (colored dots by platform) */}
                            {entries.length > 0 ? (
                              <div
                                className="pointer-events-none relative z-10 flex flex-wrap items-center gap-1 px-0.5 @2xl:hidden"
                                aria-hidden="true"
                              >
                                {entries.slice(0, 3).map((item) => (
                                  <span
                                    key={item.key}
                                    className={cn(
                                      "size-2 rounded-full",
                                      (PLATFORM_STYLES[item.platform] ?? PLATFORM_STYLES.other)!.dot,
                                    )}
                                  />
                                ))}
                                {entries.length > 3 ? (
                                  <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                                    +{entries.length - 3}
                                  </span>
                                ) : null}
                              </div>
                            ) : null}

                            {/* Desktop event chips */}
                            <div className="relative z-10 hidden min-w-0 flex-col gap-1.5 empty:hidden @2xl:flex">
                              {entries.map((item) => (
                                <EventButton
                                  key={item.key}
                                  item={item}
                                  variant={weekly ? "week" : "month"}
                                  dragging={draggingKey === item.key}
                                  disabled={busy}
                                  onOpen={(origin) => openEditor({ day: key, event: item }, origin)}
                                  onDrag={(active) => {
                                    setDraggingKey(active ? item.key : null);
                                    if (!active) setDragOverDay(null);
                                  }}
                                />
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {visibleItems.length === 0 ? (
                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-secondary/25 px-4 py-3.5 text-xs">
                        <p className="text-muted-foreground">
                          {hasFilters
                            ? "Ningún evento coincide con los filtros en este periodo."
                            : "Sin publicaciones programadas en este periodo. Pulsa cualquier día o crea un evento."}
                        </p>
                        {hasFilters ? (
                          <Button type="button" variant="outline" size="xs" onClick={resetFilters}>
                            <RotateCcw aria-hidden="true" data-icon="inline-start" />
                            Limpiar filtros
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            onClick={(event) => openEditor({ day: todayKey }, event.currentTarget)}
                          >
                            <Plus aria-hidden="true" data-icon="inline-start" />
                            Programar publicación
                          </Button>
                        )}
                      </div>
                    ) : null}
                  </>
                )}
              </CardContent>

              <CardFooter className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-t border-border bg-secondary/20 px-4 py-2.5 text-xs text-muted-foreground">
                <div className="flex flex-wrap items-center gap-1.5" aria-label="Leyenda de redes sociales">
                  <span className="font-medium text-foreground mr-1">Redes:</span>
                  {LEGEND_PLATFORMS.map((platform) => {
                    const style = PLATFORM_STYLES[platform]!;
                    const active = platformFilter === platform;
                    return (
                      <button
                        key={platform}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setPlatformFilter(active ? "all" : platform)}
                        className={cn(
                          "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          active
                            ? "border-primary bg-primary-soft text-foreground font-medium"
                            : "border-transparent bg-card/80 text-muted-foreground hover:border-border hover:text-foreground",
                        )}
                      >
                        <span aria-hidden="true" className={cn("size-2 rounded-full shrink-0", style.dot)} />
                        {PLATFORM_LABELS[platform] ?? platform}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-3" aria-label="Leyenda de estados">
                  <span className="font-medium text-foreground">Estado:</span>
                  {(["proposed", "confirmed", "published"] as EventStatus[]).map((st) => (
                    <span key={st} className="inline-flex items-center gap-1 text-[11px]">
                      <StatusGlyph status={st} />
                      {CALENDAR_STATUS_LABELS[st]}
                    </span>
                  ))}
                </div>
              </CardFooter>
            </Card>

            {/* Mobile list of visible events for Month/Week */}
            {view !== "agenda" && visibleItems.length > 0 ? (
              <section aria-label="Eventos de este periodo" className="flex min-w-0 flex-col gap-2 @2xl:hidden">
                <h2 className="type-heading">Eventos del periodo</h2>
                {visibleItems.map((item) => (
                  <EventButton
                    key={item.key}
                    item={item}
                    variant="agenda"
                    disabled={busy}
                    onOpen={(origin) => openEditor({ day: dateKey(new Date(item.date)), event: item }, origin)}
                  />
                ))}
              </section>
            ) : null}
          </>
        )}
      </PageSubview>

      <Dialog
        open={Boolean(editor)}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setEditor(null);
            setWriteError("");
          }
        }}
      >
        <DialogContent
          className="max-h-[90dvh] overflow-y-auto overscroll-contain sm:max-w-lg"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const target = focusOrigin.current?.isConnected ? focusOrigin.current : fallbackFocus.current;
            target?.focus();
          }}
        >
          {editor ? (
            <EventEditor
              editor={editor}
              contents={contents}
              contentError={contentError}
              busy={busy}
              error={writeError}
              onSave={save}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </PageBody>
  );
}

function EventButton({
  item,
  variant,
  dragging,
  disabled,
  onOpen,
  onDrag,
}: {
  item: EventItem;
  variant: "month" | "week" | "agenda";
  dragging?: boolean;
  disabled: boolean;
  onOpen: (element: HTMLButtonElement) => void;
  onDrag?: (dragging: boolean) => void;
}) {
  const date = new Date(item.date);
  const style = PLATFORM_STYLES[item.platform] ?? PLATFORM_STYLES.other!;
  const platformName = PLATFORM_LABELS[item.platform] ?? item.platform;
  const statusLabel = CALENDAR_STATUS_LABELS[item.status] ?? item.status;
  const showDay = variant === "agenda";
  const detail = (showDay ? `${shortDay.format(date)} · ` : "") + `${timeKey(date)} · ${platformName}`;

  return (
    <button
      type="button"
      disabled={disabled}
      draggable={Boolean(onDrag) && !disabled}
      title={`${item.title} — ${detail} (${statusLabel})`}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", item.key);
        onDrag?.(true);
      }}
      onDragEnd={() => onDrag?.(false)}
      onClick={(event) => onOpen(event.currentTarget)}
      className={cn(
        "group/ev flex min-w-0 w-full cursor-pointer flex-col gap-1 rounded-lg border p-2 text-left transition-[background-color,border-color,opacity,transform] duration-150 ease-[var(--ease-out)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.99]",
        style.card,
        item.status === "proposed" && "border-dashed",
        dragging && "opacity-45 scale-[0.98]",
      )}
    >
      <span className="sr-only">Editar </span>
      <div className="flex items-start justify-between gap-1.5">
        <span
          className={cn(
            "min-w-0 text-xs font-semibold leading-snug text-foreground wrap-anywhere",
            variant === "month" && "line-clamp-2",
          )}
        >
          {item.title}
        </span>
        {onDrag ? (
          <GripVertical
            aria-hidden="true"
            className="mt-0.5 hidden size-3 shrink-0 text-muted-foreground/70 opacity-0 transition-opacity group-hover/ev:opacity-100 group-focus-visible/ev:opacity-100 sm:block"
          />
        ) : null}
      </div>

      <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
        <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", style.dot)} />
        <Clock3 aria-hidden="true" className="size-3 shrink-0" />
        {showDay ? <span className="shrink-0">{shortDay.format(date)} ·</span> : null}
        <span className="shrink-0 font-mono tabular-nums">{timeKey(date)}</span>
        <span className="min-w-0 flex-1 truncate">{platformName}</span>
        <StatusGlyph status={item.status} className="shrink-0" />
        {variant === "month" ? <span className="sr-only"> · {statusLabel}</span> : null}
      </div>

      {variant !== "month" ? (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <EntityStatusBadge domain="calendar" status={item.status} />
          {item.contentId ? (
            <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
              <Link2 aria-hidden="true" className="size-3" />
              Pieza vinculada
            </span>
          ) : null}
        </div>
      ) : null}
    </button>
  );
}

function EventEditor({
  editor,
  contents,
  contentError,
  busy,
  error,
  onSave,
}: {
  editor: Editor;
  contents?: ContentItem[];
  contentError: boolean;
  busy: boolean;
  error: string;
  onSave: (fields: EventFields | null, original?: EventItem) => Promise<void>;
}) {
  const original = editor.event;
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [validation, setValidation] = useState("");
  const [contentId, setContentId] = useState(original?.contentId ?? "");
  const [dayValue, setDayValue] = useState(editor.day);

  function shiftDay(delta: number) {
    const parsed = new Date(`${dayValue}T12:00:00`);
    if (Number.isNaN(parsed.valueOf())) return;
    setDayValue(dateKey(dateAtOffset(parsed, delta)));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const date = localDateTime(String(data.get("day")), String(data.get("time")));
    const parsed = EventFields.safeParse({
      date,
      title: data.get("title"),
      platform: data.get("platform"),
      status: data.get("status"),
      contentId: contentId || undefined,
    });
    if (!parsed.success) {
      setValidation(date ? "Revisa el título y los campos obligatorios." : "Elige una fecha y hora válidas.");
      return;
    }
    setValidation("");
    void onSave(parsed.data, original);
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{original ? "Editar evento" : "Nuevo evento"}</DialogTitle>
        <DialogDescription>Define cuándo, en qué red social y con qué estado se publicará.</DialogDescription>
      </DialogHeader>
      {confirmDelete ? (
        <div className="flex flex-col gap-4">
          <p role="status" className="text-sm">
            ¿Eliminar «{original?.title}» del calendario?
          </p>
          {error ? <ErrorBanner message={error} /> : null}
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setConfirmDelete(false)}>
              Volver
            </Button>
            <Button variant="destructive" disabled={busy} onClick={() => void onSave(null, original)}>
              Confirmar eliminación
            </Button>
          </DialogFooter>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-5">
          <FieldGroup className="gap-3">
            <Field>
              <FieldLabel htmlFor="event-title">Título</FieldLabel>
              <Input
                id="event-title"
                name="title"
                autoComplete="off"
                maxLength={120}
                required
                defaultValue={original?.title}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="event-content">
                Pieza de contenido{original?.contentId ? "" : " (opcional)"}
              </FieldLabel>
              <select
                id="event-content"
                className={selectClass}
                value={contentId}
                onChange={(event) => setContentId(event.target.value)}
                aria-describedby="event-storage"
              >
                <option value="" disabled={Boolean(original?.contentId)}>
                  Sin pieza vinculada
                </option>
                {original?.contentId && !contents?.some(({ id }) => id === original.contentId) ? (
                  <option value={original.contentId}>Pieza vinculada</option>
                ) : null}
                {contents?.map(({ id, title }) => (
                  <option value={id} key={id}>
                    {title}
                  </option>
                ))}
              </select>
              <p id="event-storage" className="text-xs text-muted-foreground">
                {contentError ? "No se pudieron cargar las piezas. " : !contents ? "Cargando piezas… " : ""}
                {contentId
                  ? "Se guarda en el calendario del negocio."
                  : "Sin pieza, el evento se guarda solo en este navegador."}
              </p>
              {original?.contentId ? (
                <Link className="self-start text-sm text-primary underline underline-offset-4" href={`/app/studio/${original.contentId}`}>
                  Ver pieza vinculada
                </Link>
              ) : null}
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field>
                <FieldLabel htmlFor="event-day">Fecha</FieldLabel>
                <div className="flex items-center gap-1">
                  <Input
                    id="event-day"
                    name="day"
                    type="date"
                    min="0001-01-01"
                    max="9999-12-31"
                    required
                    value={dayValue}
                    onChange={(e) => setDayValue(e.target.value)}
                    className="h-9"
                  />
                  {original ? (
                    <>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        aria-label="Mover al día anterior"
                        title="Mover al día anterior"
                        onClick={() => shiftDay(-1)}
                      >
                        <ChevronLeft aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        aria-label="Mover al día siguiente"
                        title="Mover al día siguiente"
                        onClick={() => shiftDay(1)}
                      >
                        <ChevronRight aria-hidden="true" />
                      </Button>
                    </>
                  ) : null}
                </div>
              </Field>
              <Field>
                <FieldLabel htmlFor="event-time">Hora</FieldLabel>
                <Input
                  id="event-time"
                  name="time"
                  type="time"
                  required
                  defaultValue={original ? timeKey(new Date(original.date)) : "09:00"}
                  className="h-9"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="event-platform">Red</FieldLabel>
                <select
                  id="event-platform"
                  name="platform"
                  className={selectClass}
                  defaultValue={original?.platform ?? "instagram"}
                >
                  {Platform.options.map((platform) => (
                    <option key={platform} value={platform}>
                      {PLATFORM_LABELS[platform] ?? platform}
                    </option>
                  ))}
                </select>
              </Field>
              <Field>
                <FieldLabel htmlFor="event-status">Estado</FieldLabel>
                <select
                  id="event-status"
                  name="status"
                  className={selectClass}
                  defaultValue={original?.status ?? "proposed"}
                >
                  {Object.entries(CALENDAR_STATUS_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </FieldGroup>
          {validation || error ? <ErrorBanner message={validation || error} /> : null}
          <DialogFooter>
            {original ? (
              <Button
                type="button"
                variant="outline"
                className="text-destructive"
                disabled={busy}
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 data-icon="inline-start" aria-hidden="true" /> Eliminar
              </Button>
            ) : null}
            <Button type="submit" disabled={busy}>
              {busy ? "Guardando…" : "Guardar evento"}
            </Button>
          </DialogFooter>
        </form>
      )}
    </>
  );
}
