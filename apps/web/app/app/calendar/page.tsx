"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { CalendarDays, CalendarRange, ChevronLeft, ChevronRight, Clock3, Plus, Trash2 } from "lucide-react";
import { Platform, type Calendar, type ContentItem } from "@mos/schemas";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { EmptyStateCard, EntityStatusBadge, ErrorBanner, LoadingSkeleton } from "@/components/studio/ui-primitives";
import { PageBody, PageHeader } from "@/components/workspace/page-layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { api, ApiClientError } from "@/lib/api";
import { dateAtOffset, dateKey, dateRange, EventFields, localDateTime, readLocalEvents, timeKey, writeLocalEvent, type LocalEvent } from "@/lib/calendar-events";
import { CALENDAR_STATUS_LABELS, cn, PLATFORM_LABELS } from "@/lib/utils";

const weekdays = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const fullDay = new Intl.DateTimeFormat("es", { dateStyle: "full" });
const shortDay = new Intl.DateTimeFormat("es", { day: "numeric", month: "short" });
const month = new Intl.DateTimeFormat("es", { month: "long", year: "numeric" });
const selectClass = "h-10 min-w-0 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground";

type EventItem = EventFields & { key: string; position?: number };
type Editor = { day: string; event?: EventItem };

export default function CalendarPage() {
  const { activeBusinessId } = useWorkspace();
  return activeBusinessId ? <BusinessCalendar key={activeBusinessId} businessId={activeBusinessId} /> : (
    <PageBody>
      <PageHeader title="Calendario" icon={CalendarDays} />
      <EmptyStateCard icon={CalendarDays} title="Sin negocio seleccionado" description="Selecciona un negocio para abrir su calendario." />
    </PageBody>
  );
}

function BusinessCalendar({ businessId }: { businessId: string }) {
  const [calendar, setCalendar] = useState<Calendar | null>(null);
  const [local, setLocal] = useState<LocalEvent[]>([]);
  const [contents, setContents] = useState<ContentItem[]>();
  const [contentError, setContentError] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [writeError, setWriteError] = useState("");
  const [reload, setReload] = useState(0);
  const [cursor, setCursor] = useState(() => new Date());
  const [view, setView] = useState<"month" | "week">("month");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const lock = useRef(false);
  const focusOrigin = useRef<HTMLElement | null>(null);
  const fallbackFocus = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let active = true;
    void api.getCalendar(businessId).then((value) => {
      if (!active) return;
      setCalendar(value);
      setLoadError("");
    }, () => {
      if (active) setLoadError("No se pudo cargar el calendario.");
    });
    return () => { active = false; };
  }, [businessId, reload]);

  useEffect(() => {
    const loadLocal = () => setLocal(readLocalEvents(businessId));
    loadLocal();
    window.addEventListener("storage", loadLocal);
    return () => window.removeEventListener("storage", loadLocal);
  }, [businessId]);

  function openEditor(next: Editor, origin: HTMLElement) {
    focusOrigin.current = origin;
    setWriteError("");
    setEditor(next);
    if (!contents && !contentError) {
      void api.listCampaigns(businessId)
        .then((campaigns) => Promise.all(campaigns.map(({ id }) => api.getCampaign(id))))
        .then((campaigns) => setContents(campaigns.flatMap((campaign) => campaign.contents)), () => setContentError(true));
    }
  }

  const weekly = view === "week";
  const days = dateRange(cursor, weekly);
  const todayKey = dateKey(new Date());
  const linked: EventItem[] = (calendar?.entries ?? []).map((entry, position) => ({
    ...entry,
    title: entry.note || entry.format,
    key: `linked-${position}`,
    position,
  }));
  const items = [...linked, ...local.map((event) => ({ ...event, key: event.id }))]
    .sort((left, right) => left.date.localeCompare(right.date));
  const grouped = new Map<string, EventItem[]>();
  for (const item of items) {
    const key = dateKey(new Date(item.date));
    const list = grouped.get(key);
    if (list) list.push(item);
    else grouped.set(key, [item]);
  }
  const visibleItems = days.flatMap((day) => grouped.get(dateKey(day)) ?? []);

  async function save(fields: EventFields | null, original?: EventItem) {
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
        if (original && original.position === undefined) setLocal(writeLocalEvent(businessId, original.key, null));
      } else {
        setLocal(writeLocalEvent(businessId, original?.key ?? crypto.randomUUID(), fields));
      }
      setAnnouncement(fields ? "Evento guardado." : "Evento eliminado.");
      setEditor(null);
    } catch (error) {
      const conflict = error instanceof ApiClientError && error.isVersionConflict;
      setWriteError(conflict ? "El calendario cambió. Vuelve a abrir el evento desde la vista actualizada." : "No se pudo guardar el cambio. Inténtalo de nuevo.");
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
    setCursor(weekly ? dateAtOffset(cursor, step * 7) : new Date(cursor.getFullYear(), cursor.getMonth() + step, 1));
  }

  return (
    <PageBody className="workspace-view-enter">
      <PageHeader title="Calendario" icon={CalendarDays} description="Planifica publicaciones y mueve eventos entre fechas."
        actions={
          <ToggleGroup type="single" variant="outline" aria-label="Vista del calendario" value={view}
            onValueChange={(next) => { if (next === "month" || next === "week") setView(next); }}>
            <ToggleGroupItem value="month"><CalendarDays aria-hidden="true" /> Mes</ToggleGroupItem>
            <ToggleGroupItem value="week"><CalendarRange aria-hidden="true" /> Semana</ToggleGroupItem>
          </ToggleGroup>
        }
      />
      <span className="sr-only" role="status">{announcement}</span>
      {writeError && !editor ? <ErrorBanner message={writeError} /> : null}
      {loadError ? <ErrorBanner message={loadError} onRetry={() => setReload((value) => value + 1)} /> : !calendar ? <LoadingSkeleton rows={3} /> : (
        <>
          <Card className="min-w-0 gap-0 overflow-hidden py-0">
            <CardHeader className="flex flex-wrap items-center justify-between gap-3 border-b px-3 py-3 sm:px-5">
              <CardTitle as="h2" className="text-base first-letter:uppercase" aria-live="polite">
                {weekly ? `${shortDay.format(days[0]!)} – ${shortDay.format(days[6]!)} · ${cursor.getFullYear()}` : month.format(cursor)}
              </CardTitle>
              <div className="flex items-center gap-1">
                <Button ref={fallbackFocus} variant="outline" size="icon" aria-label={weekly ? "Semana anterior" : "Mes anterior"} onClick={() => navigate(-1)}><ChevronLeft aria-hidden="true" /></Button>
                <Button variant="outline" onClick={() => setCursor(new Date())}>Hoy</Button>
                <Button variant="outline" size="icon" aria-label={weekly ? "Semana siguiente" : "Mes siguiente"} onClick={() => navigate(1)}><ChevronRight aria-hidden="true" /></Button>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div className="grid grid-cols-7 border-b bg-muted/50 text-center text-xs text-muted-foreground" aria-hidden="true">
                {weekdays.map((day) => <span className="py-2" key={day}>{day}</span>)}
              </div>
              <div className={cn("grid grid-cols-7", dragging && "select-none")}>
                {days.map((day) => {
                  const key = dateKey(day);
                  const entries = grouped.get(key) ?? [];
                  const today = key === todayKey;
                  return (
                    <div key={key} className={cn("group relative isolate flex min-h-14 min-w-0 flex-col gap-1 border-b border-e p-1 last:border-e-0 @2xl:min-h-27 @2xl:p-2",
                      weekly && "@2xl:min-h-64",
                      today ? "bg-primary-soft" : !weekly && day.getMonth() !== cursor.getMonth() ? "bg-muted/45" : "bg-card")}
                      onDragOver={(event) => {
                        if (dragging && !busy) {
                          event.preventDefault();
                          event.dataTransfer.dropEffect = "move";
                        }
                      }}
                      onDrop={(event) => {
                        if (!dragging || busy) return;
                        event.preventDefault();
                        setDragging(false);
                        const original = items.find((item) => item.key === event.dataTransfer.getData("text/plain"));
                        if (!original || dateKey(new Date(original.date)) === key) return;
                        const date = localDateTime(key, timeKey(new Date(original.date)));
                        if (date) void save({ ...original, date }, original);
                        else setWriteError("Esa hora no existe en el día elegido. Cambia la hora desde Editar evento.");
                      }}
                    >
                      <button type="button" className="absolute inset-0 z-0 rounded-sm transition-colors hover:bg-accent/70 focus-visible:-outline-offset-2"
                        aria-label={`Crear evento el ${fullDay.format(day)}`} aria-current={today ? "date" : undefined}
                        disabled={busy} onClick={(event) => openEditor({ day: key }, event.currentTarget)} />
                      <div className="pointer-events-none relative flex items-center justify-between gap-0.5">
                        <span className={cn("flex size-6 items-center justify-center rounded-full text-xs font-medium tabular-nums", today ? "bg-primary text-primary-foreground" : "text-foreground")}>{day.getDate()}</span>
                        <Plus className="hidden size-4 text-primary opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 @2xl:block" aria-hidden="true" />
                      </div>
                      {entries.length ? <span className="pointer-events-none relative px-1 text-[11px] text-muted-foreground @2xl:hidden" aria-hidden="true">{entries.length} <span className="inline-block size-1.5 rounded-full bg-primary" /></span> : null}
                      <div className="relative hidden min-w-0 flex-col gap-1 empty:hidden @2xl:flex">
                        {entries.map((item) => (
                          <EventButton key={item.key} item={item} disabled={busy}
                            onOpen={(origin) => openEditor({ day: key, event: item }, origin)}
                            onDrag={(next) => setDragging(next)} />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
          {visibleItems.length ? (
            <section aria-label="Eventos de este periodo" className="flex min-w-0 flex-col gap-2 @2xl:hidden">
              <h2 className="type-heading">Eventos del periodo</h2>
              {visibleItems.map((item) => <EventButton key={item.key} item={item} showDay disabled={busy}
                onOpen={(origin) => openEditor({ day: dateKey(new Date(item.date)), event: item }, origin)} />)}
            </section>
          ) : null}
        </>
      )}

      <Dialog open={Boolean(editor)} onOpenChange={(open) => {
        if (!open && !busy) { setEditor(null); setWriteError(""); }
      }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto overscroll-contain sm:max-w-lg" onCloseAutoFocus={(event) => {
          event.preventDefault();
          const target = focusOrigin.current?.isConnected ? focusOrigin.current : fallbackFocus.current;
          target?.focus();
        }}>
          {editor ? <EventEditor editor={editor} contents={contents} contentError={contentError} busy={busy} error={writeError} onSave={save} /> : null}
        </DialogContent>
      </Dialog>
    </PageBody>
  );
}

function EventButton({ item, showDay, disabled, onOpen, onDrag }: {
  item: EventItem;
  showDay?: boolean;
  disabled: boolean;
  onOpen: (element: HTMLButtonElement) => void;
  onDrag?: (dragging: boolean) => void;
}) {
  const date = new Date(item.date);
  const detail = (showDay ? shortDay.format(date) + " · " : "") + timeKey(date) + " · " + (PLATFORM_LABELS[item.platform] ?? item.platform);
  return (
    <button type="button" disabled={disabled} draggable={Boolean(onDrag) && !disabled}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", item.key);
        onDrag?.(true);
      }}
      onDragEnd={() => onDrag?.(false)}
      onClick={(event) => onOpen(event.currentTarget)}
      className="flex min-w-0 cursor-pointer flex-col gap-1 rounded-md border bg-background p-2 text-left transition-colors duration-150 hover:bg-accent"
      aria-label={"Editar " + item.title + " " + detail + (showDay ? " " + CALENDAR_STATUS_LABELS[item.status] : "")}
    >
      <span className={cn("text-xs font-semibold", showDay ? "wrap-anywhere" : "truncate")}>{item.title}</span>
      <span className="flex items-center gap-1 truncate text-[11px] text-muted-foreground">
        <Clock3 aria-hidden="true" className="size-3 shrink-0" />
        {detail}
      </span>
      {showDay ? <EntityStatusBadge domain="calendar" status={item.status} /> : null}
    </button>
  );
}

function EventEditor({ editor, contents, contentError, busy, error, onSave }: {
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

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const date = localDateTime(String(data.get("day")), String(data.get("time")));
    const parsed = EventFields.safeParse({ date, title: data.get("title"), platform: data.get("platform"), status: data.get("status"), contentId: contentId || undefined });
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
        <DialogDescription>Define cuándo y dónde se publicará.</DialogDescription>
      </DialogHeader>
      {confirmDelete ? (
        <div className="flex flex-col gap-4">
          <p role="status" className="text-sm">¿Eliminar «{original?.title}» del calendario?</p>
          {error ? <ErrorBanner message={error} /> : null}
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setConfirmDelete(false)}>Volver</Button>
            <Button variant="destructive" disabled={busy} onClick={() => void onSave(null, original)}>Confirmar eliminación</Button>
          </DialogFooter>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-5">
          <FieldGroup className="gap-3">
            <Field>
              <FieldLabel htmlFor="event-title">Título</FieldLabel>
              <Input id="event-title" name="title" autoComplete="off" maxLength={120} required defaultValue={original?.title} />
            </Field>
            <Field>
              <FieldLabel htmlFor="event-content">Pieza de contenido{original?.contentId ? "" : " (opcional)"}</FieldLabel>
              <select id="event-content" className={selectClass} value={contentId} onChange={(event) => setContentId(event.target.value)} aria-describedby="event-storage">
                <option value="" disabled={Boolean(original?.contentId)}>Sin pieza vinculada</option>
                {original?.contentId && !contents?.some(({ id }) => id === original.contentId)
                  ? <option value={original.contentId}>Pieza vinculada</option> : null}
                {contents?.map(({ id, title }) => <option value={id} key={id}>{title}</option>)}
              </select>
              <p id="event-storage" className="text-xs text-muted-foreground">
                {contentError ? "No se pudieron cargar las piezas. " : !contents ? "Cargando piezas… " : ""}
                {contentId ? "Se guarda en el calendario del negocio." : "Sin pieza, el evento se guarda solo en este navegador."}
              </p>
              {original?.contentId ? <Link className="self-start text-sm text-primary underline" href={`/app/studio/${original.contentId}`}>Ver pieza vinculada</Link> : null}
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field>
                <FieldLabel htmlFor="event-day">Fecha</FieldLabel>
                <Input id="event-day" name="day" type="date" min="0001-01-01" max="9999-12-31" required defaultValue={editor.day} />
              </Field>
              <Field>
                <FieldLabel htmlFor="event-time">Hora</FieldLabel>
                <Input id="event-time" name="time" type="time" required defaultValue={original ? timeKey(new Date(original.date)) : "09:00"} />
              </Field>
              <Field>
                <FieldLabel htmlFor="event-platform">Red</FieldLabel>
                <select id="event-platform" name="platform" className={selectClass} defaultValue={original?.platform ?? "instagram"}>
                  {Platform.options.map((platform) => <option key={platform} value={platform}>{PLATFORM_LABELS[platform] ?? platform}</option>)}
                </select>
              </Field>
              <Field>
                <FieldLabel htmlFor="event-status">Estado</FieldLabel>
                <select id="event-status" name="status" className={selectClass} defaultValue={original?.status ?? "proposed"}>
                  {Object.entries(CALENDAR_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </Field>
            </div>
          </FieldGroup>
          {validation || error ? <ErrorBanner message={validation || error} /> : null}
          <DialogFooter>
            {original ? <Button type="button" variant="outline" className="text-destructive" disabled={busy} onClick={() => setConfirmDelete(true)}><Trash2 data-icon="inline-start" aria-hidden="true" /> Eliminar</Button> : null}
            <Button type="submit" disabled={busy}>{busy ? "Guardando…" : "Guardar evento"}</Button>
          </DialogFooter>
        </form>
      )}
    </>
  );
}
