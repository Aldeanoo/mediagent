"use client";

import * as React from "react";
import Link from "next/link";
import { AlertCircle, CalendarDays, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import type { Calendar } from "@mos/schemas";
import { useWorkspace } from "@/components/providers/workspace-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SegmentedTabs } from "@/components/ui/controls";
import { api } from "@/lib/api";
import {
  CALENDAR_STATUS_LABELS,
  cn,
  formatDayMonth,
  PLATFORM_LABELS,
} from "@/lib/utils";

const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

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
  const [view, setView] = React.useState<string>("month");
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

  const statusVariant = (status: string) =>
    status === "published" ? "ok" : status === "confirmed" ? "accent" : "warn";

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-3xl font-semibold text-ink">Calendario</h1>
          <p className="text-sm text-ink-muted">
            Planificación de salidas por canal, formato y estado de confirmación.
          </p>
        </div>

        <SegmentedTabs
          value={view}
          onValueChange={setView}
          items={[
            { value: "month", label: "Mes" },
            { value: "list", label: "Lista", count: entries.length },
          ]}
        />
      </div>

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#ecc0c0] bg-error-soft p-4 text-sm text-error"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          <Button variant="outline" size="sm" onClick={() => setReloadTick((t) => t + 1)}>
            <RefreshCw className="h-3.5 w-3.5" />
            Reintentar
          </Button>
        </div>
      ) : loading ? (
        <div className="h-80 rounded-xl bg-muted" />
      ) : entries.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center space-y-2">
            <CalendarDays className="h-8 w-8 mx-auto text-ink-subtle" />
            <p className="text-sm text-ink-muted">
              No hay publicaciones programadas todavía para este negocio.
            </p>
          </CardContent>
        </Card>
      ) : view === "list" ? (
        <div className="space-y-3">
          {entries.map((entry, idx) => (
            <Card key={`${entry.contentId}-${entry.platform}-${idx}`}>
              <CardContent className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={statusVariant(entry.status)}>
                      {CALENDAR_STATUS_LABELS[entry.status] ?? entry.status}
                    </Badge>
                    <Badge variant="neutral">
                      {PLATFORM_LABELS[entry.platform] ?? entry.platform}
                    </Badge>
                    <span className="text-xs text-ink-subtle">{entry.format}</span>
                  </div>
                  <p className="text-sm font-medium text-ink capitalize">
                    {formatDayMonth(entry.date)}
                  </p>
                  {entry.note ? (
                    <p className="text-xs text-ink-muted leading-relaxed">{entry.note}</p>
                  ) : null}
                </div>
                <Button variant="outline" size="sm" asChild className="shrink-0">
                  <Link href={`/app/studio/${entry.contentId}`}>Ver pieza</Link>
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          <CardContent className="p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold text-ink">
                {monthLabel}
              </h2>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Mes anterior"
                  onClick={() =>
                    setMonthCursor(
                      (prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1)
                    )
                  }
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Mes siguiente"
                  onClick={() =>
                    setMonthCursor(
                      (prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1)
                    )
                  }
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* Responsive month grid (scrolls gracefully on narrow screens, readable list fallback hint) */}
            <div className="overflow-x-auto -mx-2 px-2">
              <div className="min-w-[600px]">
                <div className="grid grid-cols-7 gap-1.5 mb-1.5">
                  {WEEKDAYS.map((day) => (
                    <div
                      key={day}
                      className="text-center text-xs font-medium text-ink-muted py-1"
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
                          className="min-h-[96px] rounded-lg bg-muted/35"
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
                          "min-h-[96px] rounded-lg border p-2 space-y-1.5",
                          isToday
                            ? "border-accent bg-accent-soft/25"
                            : "border-border bg-canvas/70"
                        )}
                      >
                        <span
                          className={cn(
                            "inline-block text-xs font-medium tabular-nums",
                            isToday ? "text-accent font-semibold" : "text-ink-muted"
                          )}
                        >
                          {day.getDate()}
                        </span>

                        <div className="space-y-1">
                          {dayEntries.map((entry, idx) => (
                            <Link
                              key={`${entry.contentId}-${idx}`}
                              href={`/app/studio/${entry.contentId}`}
                              className="block rounded-md border border-border bg-panel p-1.5 text-[11px] hover:border-accent transition-colors"
                            >
                              <span className="font-medium text-ink block truncate">
                                {PLATFORM_LABELS[entry.platform] ?? entry.platform}
                              </span>
                              <span className="text-ink-subtle block truncate">
                                {entry.format} ·{" "}
                                {CALENDAR_STATUS_LABELS[entry.status] ?? entry.status}
                              </span>
                            </Link>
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
