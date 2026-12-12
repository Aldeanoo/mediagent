"use client";

import { useId } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  XAxis,
  YAxis,
} from "recharts";
import type {
  SocialDailyPoint,
  SocialPlatformRollup,
  WebTimeseriesPoint,
} from "@mos/schemas";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { PLATFORM_LABELS } from "@/lib/utils";

const shortDateFormatter = new Intl.DateTimeFormat("es-ES", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

const shortMonthFormatter = new Intl.DateTimeFormat("es-ES", {
  month: "short",
  year: "2-digit",
  timeZone: "UTC",
});

function formatShortDay(isoDay: string): string {
  const parsed = Date.parse(isoDay.length === 10 ? `${isoDay}T12:00:00Z` : isoDay);
  if (Number.isNaN(parsed)) return isoDay;
  return shortDateFormatter.format(new Date(parsed));
}

function formatWebBucket(raw: string, unit: "hour" | "day" | "month" = "day"): string {
  if (unit === "hour") {
    // "2026-12-10 14:00" or "2026-12-10T14:00"
    const normalized = raw.includes(" ") ? raw.replace(" ", "T") : raw;
    const hourPart = normalized.slice(11, 16);
    if (/^\d{2}:\d{2}$/.test(hourPart)) return hourPart;
    return raw;
  }
  if (unit === "month" && /^\d{4}-\d{2}$/.test(raw)) {
    const parsed = Date.parse(`${raw}-15T12:00:00Z`);
    return Number.isNaN(parsed) ? raw : shortMonthFormatter.format(new Date(parsed));
  }
  return formatShortDay(raw);
}

const axisTickStyle = { fill: "var(--muted-foreground)", fontSize: 12 };

const socialTrendConfig = {
  views: { label: "Reproducciones", color: "var(--chart-1)" },
  interactions: { label: "Interacciones", color: "var(--chart-2)" },
} satisfies ChartConfig;

export function SocialTrendChart({ data }: { data: SocialDailyPoint[] }) {
  const uid = useId().replace(/:/g, "");
  const chartData = data.map((point) => ({
    ...point,
    dayLabel: formatShortDay(point.date),
  }));

  return (
    <ChartContainer config={socialTrendConfig} className="h-[280px] w-full aspect-auto">
      <AreaChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id={`${uid}-views`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="var(--color-views)" stopOpacity={0.26} />
            <stop offset="95%" stopColor="var(--color-views)" stopOpacity={0.02} />
          </linearGradient>
          <linearGradient id={`${uid}-interactions`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="var(--color-interactions)" stopOpacity={0.28} />
            <stop offset="95%" stopColor="var(--color-interactions)" stopOpacity={0.03} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" strokeOpacity={0.85} />
        <XAxis
          dataKey="dayLabel"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={24}
          tick={axisTickStyle}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={48}
          tick={axisTickStyle}
          tickFormatter={(v: number) =>
            v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : String(v)
          }
        />
        <ChartTooltip content={<ChartTooltipContent indicator="line" />} />
        <ChartLegend content={<ChartLegendContent />} />
        <Area
          type="monotone"
          dataKey="views"
          stroke="var(--color-views)"
          fill={`url(#${uid}-views)`}
          strokeWidth={2}
          isAnimationActive={false}
        />
        <Area
          type="monotone"
          dataKey="interactions"
          stroke="var(--color-interactions)"
          fill={`url(#${uid}-interactions)`}
          strokeWidth={2}
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}

const platformBreakdownConfig = {
  views: { label: "Reproducciones", color: "var(--chart-1)" },
  interactions: { label: "Interacciones", color: "var(--chart-2)" },
} satisfies ChartConfig;

export function PlatformBreakdownChart({ data }: { data: SocialPlatformRollup[] }) {
  const chartData = data.map((row) => ({
    platform: PLATFORM_LABELS[row.provider] ?? row.provider,
    views: row.views,
    interactions: row.interactions,
  }));

  return (
    <ChartContainer config={platformBreakdownConfig} className="h-[280px] w-full aspect-auto">
      <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" strokeOpacity={0.85} />
        <XAxis dataKey="platform" tickLine={false} axisLine={false} tickMargin={8} tick={axisTickStyle} />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={48}
          tick={axisTickStyle}
          tickFormatter={(v: number) =>
            v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : String(v)
          }
        />
        <ChartTooltip content={<ChartTooltipContent />} />
        <ChartLegend content={<ChartLegendContent />} />
        <Bar
          dataKey="views"
          fill="var(--color-views)"
          radius={[6, 6, 0, 0]}
          maxBarSize={44}
          isAnimationActive={false}
        />
        <Bar
          dataKey="interactions"
          fill="var(--color-interactions)"
          radius={[6, 6, 0, 0]}
          maxBarSize={44}
          isAnimationActive={false}
        />
      </BarChart>
    </ChartContainer>
  );
}

const webTrafficConfig = {
  pageviews: { label: "Páginas vistas", color: "var(--chart-1)" },
  visitors: { label: "Visitantes", color: "var(--chart-2)" },
  previousPageviews: { label: "Páginas vistas (anterior)", color: "var(--chart-4)" },
} satisfies ChartConfig;

export function WebTrafficChart({
  data,
  previousData,
  unit = "day",
}: {
  data: WebTimeseriesPoint[];
  previousData?: WebTimeseriesPoint[];
  unit?: "hour" | "day" | "month";
}) {
  const uid = useId().replace(/:/g, "");
  const hasPrevious = Boolean(previousData && previousData.length > 0);
  const chartData = data.map((point, index) => ({
    ...point,
    dayLabel: formatWebBucket(point.date, unit),
    previousPageviews: hasPrevious ? previousData?.[index]?.pageviews : undefined,
  }));

  return (
    <ChartContainer config={webTrafficConfig} className="h-[280px] w-full aspect-auto">
      <AreaChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id={`${uid}-pageviews`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="var(--color-pageviews)" stopOpacity={0.26} />
            <stop offset="95%" stopColor="var(--color-pageviews)" stopOpacity={0.02} />
          </linearGradient>
          <linearGradient id={`${uid}-visitors`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="var(--color-visitors)" stopOpacity={0.28} />
            <stop offset="95%" stopColor="var(--color-visitors)" stopOpacity={0.03} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" strokeOpacity={0.85} />
        <XAxis
          dataKey="dayLabel"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={24}
          tick={axisTickStyle}
        />
        <YAxis tickLine={false} axisLine={false} width={44} tick={axisTickStyle} />
        <ChartTooltip content={<ChartTooltipContent indicator="line" />} />
        <ChartLegend content={<ChartLegendContent />} />
        {hasPrevious ? (
          <Area
            type="monotone"
            dataKey="previousPageviews"
            stroke="var(--color-previousPageviews)"
            strokeDasharray="4 4"
            fill="none"
            strokeWidth={1.75}
            isAnimationActive={false}
          />
        ) : null}
        <Area
          type="monotone"
          dataKey="pageviews"
          stroke="var(--color-pageviews)"
          fill={`url(#${uid}-pageviews)`}
          strokeWidth={2}
          isAnimationActive={false}
        />
        <Area
          type="monotone"
          dataKey="visitors"
          stroke="var(--color-visitors)"
          fill={`url(#${uid}-visitors)`}
          strokeWidth={2}
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}
