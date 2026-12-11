"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import type { Calendar } from "@mos/schemas";
import { useWorkspace } from "@/components/providers/workspace-provider";
import {
  EmptyStateCard,
  EntityStatusBadge,
  ErrorBanner,
  LoadingSkeleton,
  PageHeader,
  ToneBadge,
} from "@/components/studio/ui-primitives";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { api } from "@/lib/api";
import {
  CALENDAR_STATUS_LABELS,
  cn,
  formatDayMonth,
  PLATFORM_LABELS,
} from "@/lib/utils";

const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

function capitalizeFirst(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

function dateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export default function CalendarPage() {
  const { activeBusinessId } = useWorkspace();
  const [calendar, setCalendar] = React.useState<Calendar | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadTick, setReloadTick] = React.useState(0);
  const [view, setView] = React.useState<"month" | "list">("month");
  const [monthCursor, setMonthCursor] = React.useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  React.useEffect(() => {
    if (!activeBusinessId) {
      setCalendar(null);
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    void api
      .getCalendar(activeBusinessId)
      .then((cal) => {
        if (!cancelled) setCalendar(cal);
      })
      .catch((err) => {
        if (!cancelled) {
          setCalendar(null);
          setError(
            err instanceof Error ? err.message : "No se pudo cargar el calendario."
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeBusinessId, reloadTick]);

  const entries = React.useMemo(
    () =>
      [...(calendar?.entries ?? [])].sort(
        (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
      ),
    [calendar]
  );

  const entriesByDay = React.useMemo(() => {
    const map = new Map<string, Calendar["entries"]>();
    for (const entry of entries) {
      const k = dateKey(new Date(entry.date));
      const existing = map.get(k) ?? [];
      existing.push(entry);
      map.set(k, existing);
    }
    return map;
  }, [entries]);

  const rawMonthLabel = new Intl.DateTimeFormat("es-ES", {
    month: "long",
    year: "numeric",
  }).format(monthCursor);
  const monthLabel = rawMonthLabel.charAt(0).toUpperCase() + rawMonthLabel.slice(1);

  const gridDays = React.useMemo(() => {
    const year = monthCursor.getFullYear();
    const month = monthCursor.getMonth();
    const first = new Date(year, month, 1);
    const startWeekday = (first.getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<Date | null> = [];
    for (let i = 0; i < startWeekday; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [monthCursor]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Calendario"
        description="Planificación de salidas por canal, formato y estado de confirmación."
        actions={
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={view}
            onValueChange={(next) => {
              if (next === "month" || next === "list") setView(next);
            }}
            aria-label="Cambiar vista del calendario"
          >
            <ToggleGroupItem value="month" className="text-xs px-3">
              Mes
            </ToggleGroupItem>
            <ToggleGroupItem value="list" className="text-xs px-3 gap-1.5">
              <span>Lista</span>
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                {entries.length}
              </span>
            </ToggleGroupItem>
          </ToggleGroup>
        }
      />

      {error ? (
        <ErrorBanner
          message={error}
          onRetry={() => setReloadTick((t) => t + 1)}
        />
      ) : loading ? (
        <LoadingSkeleton rows={3} />
      ) : entries.length === 0 ? (
        <EmptyStateCard
          icon={CalendarDays}
          title="Sin publicaciones programadas"
          description="Cuando apruebes una pieza en el estudio de contenido podrás proponer o confirmar su fecha de salida aquí."
          action={
            <Button variant="outline" size="sm" asChild>
              <Link href="/app/studio">Ir al estudio de contenido</Link>
            </Button>
          }
        />
      ) : view === "list" ? (
        <Card className="overflow-hidden py-0 gap-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Fecha</TableHead>
                <TableHead>Canal y formato</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead className="hidden md:table-cell">Nota</TableHead>
                <TableHead className="pr-4 text-right">Pieza</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((entry, idx) => (
                <TableRow key={`${entry.contentId}-${entry.platform}-${idx}`}>
                  <TableCell className="pl-4 font-medium text-foreground">
                    {capitalizeFirst(formatDayMonth(entry.date))}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <ToneBadge tone="neutral">
                        {PLATFORM_LABELS[entry.platform] ?? entry.platform}
                      </ToneBadge>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {entry.format}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <EntityStatusBadge domain="calendar" status={entry.status} />
                  </TableCell>
                  <TableCell className="hidden md:table-cell whitespace-normal text-xs text-muted-foreground max-w-sm">
                    {entry.note ?? "—"}
                  </TableCell>
                  <TableCell className="pr-4 text-right">
                    <Button variant="outline" size="sm" asChild>
                      <Link href={`/app/studio/${entry.contentId}`}>
                        Ver pieza
                        <ArrowUpRight aria-hidden="true" data-icon="inline-end" />
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      ) : (
        <Card className="overflow-hidden py-5 gap-4">
          <CardHeader className="px-5 flex flex-row items-center justify-between gap-2">
            <CardTitle className="font-sans text-base font-semibold">
              {monthLabel}
            </CardTitle>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 px-2.5 text-xs"
                onClick={() => {
                  const now = new Date();
                  setMonthCursor(new Date(now.getFullYear(), now.getMonth(), 1));
                }}
              >
                Hoy
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-8"
                aria-label="Mes anterior"
                onClick={() =>
                  setMonthCursor(
                    (prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1)
                  )
                }
              >
                <ChevronLeft aria-hidden="true" className="size-4" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="size-8"
                aria-label="Mes siguiente"
                onClick={() =>
                  setMonthCursor(
                    (prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1)
                  )
                }
              >
                <ChevronRight aria-hidden="true" className="size-4" />
              </Button>
            </div>
          </CardHeader>

          <CardContent className="px-5 pt-0">
            <div className="overflow-x-auto -mx-2 px-2">
              <div className="min-w-[580px]">
                <div className="grid grid-cols-7 gap-1.5 mb-1.5">
                  {WEEKDAYS.map((day) => (
                    <div
                      key={day}
                      className="text-center text-[11px] font-medium uppercase tracking-[0.04em] text-muted-foreground py-1"
                    >
                      {day}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1.5">
                  {gridDays.map((day, i) => {
                    if (!day) {
                      return (
                        <div
                          key={`empty-${i}`}
                          className="min-h-[92px] rounded-lg bg-muted/40"
                        />
                      );
                    }
                    const key = dateKey(day);
                    const dayEntries = entriesByDay.get(key) ?? [];
                    const isToday = key === dateKey(new Date());
                    return (
                      <div
                        key={key}
                        className={cn(
                          "min-h-[92px] rounded-lg border p-2 flex flex-col gap-1.5",
                          isToday
                            ? "border-primary bg-primary/5"
                            : "border-border bg-background/80"
                        )}
                      >
                        <span
                          className={cn(
                            "inline-block font-mono text-xs tabular-nums",
                            isToday
                              ? "text-primary font-semibold"
                              : "text-muted-foreground"
                          )}
                        >
                          {day.getDate()}
                        </span>

                        <div className="flex flex-col gap-1">
                          {dayEntries.map((entry, idx) => (
                            <HoverCard key={`${entry.contentId}-${idx}`} openDelay={150}>
                              <HoverCardTrigger asChild>
                                <Link
                                  href={`/app/studio/${entry.contentId}`}
                                  className="block rounded-md border border-border bg-card p-1.5 text-[11px] transition-colors duration-150 ease-out hover:border-primary"
                                >
                                  <span className="font-medium text-foreground block truncate">
                                    {PLATFORM_LABELS[entry.platform] ?? entry.platform}
                                  </span>
                                  <span className="text-muted-foreground block truncate">
                                    {entry.format} ·{" "}
                                    {CALENDAR_STATUS_LABELS[entry.status] ?? entry.status}
                                  </span>
                                </Link>
                              </HoverCardTrigger>
                              <HoverCardContent align="start" className="w-64 p-3.5">
                                <div className="flex flex-col gap-2">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-semibold text-foreground">
                                      {capitalizeFirst(formatDayMonth(entry.date))}
                                    </span>
                                    <EntityStatusBadge domain="calendar" status={entry.status} />
                                  </div>
                                  <div className="flex items-center gap-1.5 text-xs">
                                    <ToneBadge tone="neutral">
                                      {PLATFORM_LABELS[entry.platform] ?? entry.platform}
                                    </ToneBadge>
                                    <span className="font-mono text-[11px] text-muted-foreground">
                                      {entry.format}
                                    </span>
                                  </div>
                                  {entry.note ? (
                                    <p className="text-xs text-muted-foreground leading-relaxed">
                                      {entry.note}
                                    </p>
                                  ) : null}
                                </div>
                              </HoverCardContent>
                            </HoverCard>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
