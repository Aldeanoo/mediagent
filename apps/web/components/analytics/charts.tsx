"use client";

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

function formatShortDay(isoDay: string): string {
  const parsed = Date.parse(isoDay.length === 10 ? `${isoDay}T12:00:00Z` : isoDay);
  if (Number.isNaN(parsed)) return isoDay;
  return shortDateFormatter.format(new Date(parsed));
}

const socialTrendConfig = {
  views: { label: "Reproducciones", color: "var(--chart-1)" },
  interactions: { label: "Interacciones", color: "var(--chart-2)" },
} satisfies ChartConfig;

export function SocialTrendChart({ data }: { data: SocialDailyPoint[] }) {
  const chartData = data.map((point) => ({
    ...point,
    dayLabel: formatShortDay(point.date),
  }));

  return (
    <ChartContainer config={socialTrendConfig} className="h-[260px] w-full aspect-auto">
      <AreaChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis
          dataKey="dayLabel"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={24}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={48}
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
          fill="var(--color-views)"
          fillOpacity={0.14}
          strokeWidth={2}
          isAnimationActive={false}
        />
        <Area
          type="monotone"
          dataKey="interactions"
          stroke="var(--color-interactions)"
          fill="var(--color-interactions)"
          fillOpacity={0.18}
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
    <ChartContainer config={platformBreakdownConfig} className="h-[240px] w-full aspect-auto">
      <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis dataKey="platform" tickLine={false} axisLine={false} tickMargin={8} />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={48}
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
} satisfies ChartConfig;

export function WebTrafficChart({ data }: { data: WebTimeseriesPoint[] }) {
  const chartData = data.map((point) => ({
    ...point,
    dayLabel: formatShortDay(point.date),
  }));

  return (
    <ChartContainer config={webTrafficConfig} className="h-[260px] w-full aspect-auto">
      <AreaChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis
          dataKey="dayLabel"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={24}
        />
        <YAxis tickLine={false} axisLine={false} width={44} />
        <ChartTooltip content={<ChartTooltipContent indicator="line" />} />
        <ChartLegend content={<ChartLegendContent />} />
        <Area
          type="monotone"
          dataKey="pageviews"
          stroke="var(--color-pageviews)"
          fill="var(--color-pageviews)"
          fillOpacity={0.14}
          strokeWidth={2}
          isAnimationActive={false}
        />
        <Area
          type="monotone"
          dataKey="visitors"
          stroke="var(--color-visitors)"
          fill="var(--color-visitors)"
          fillOpacity={0.18}
          strokeWidth={2}
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  );
}
