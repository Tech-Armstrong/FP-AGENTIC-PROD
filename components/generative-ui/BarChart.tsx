"use client";

import { useId, useMemo, useState } from "react";
import { useTheme } from "next-themes";
import { z } from "zod";
import {
  Bar,
  BarChart as RechartsBarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipProps,
} from "recharts";
import { ChartTooltipCard } from "@/components/ui/ChartTooltip";
import { formatChartValue, getBrandAccent } from "@/lib/chartTools";
import { ChartEmptyState } from "./ChartToolShell";

export const chartDatumSchema = z.object({
  label: z.string(),
  value: z.coerce.number().finite(),
});

/** Zod schema for useComponent — must match agent tool args. */
export const BarChartProps = z.object({
  title: z.string().optional(),
  data: z.array(chartDatumSchema),
  xAxisLabel: z.string().optional(),
  yAxisLabel: z.string().optional(),
});

export type BarChartComponentProps = z.infer<typeof BarChartProps>;

function BarTooltip({ active, payload, label, color, caption }: TooltipProps<number, string> & { color: string; caption?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <ChartTooltipCard
      key={String(label)}
      label={String(label)}
      value={formatChartValue(Number(payload[0].value))}
      color={color}
      caption={caption}
    />
  );
}

export function BarChart({
  title,
  data,
  xAxisLabel,
  yAxisLabel,
}: BarChartComponentProps) {
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const accent = getBrandAccent(isDark);
  const tickColor = isDark ? "#9ba1b4" : "#6c7289";
  const gridColor = isDark ? "#272c44" : "#e1e4ec";
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const gradId = `bar-grad-${useId().replace(/:/g, "")}`;

  const rows = useMemo(
    () =>
      (data ?? [])
        .filter((d) => d && typeof d.label === "string" && Number.isFinite(d.value))
        .map((d) => ({ label: d.label, value: d.value })),
    [data],
  );

  if (!rows.length) {
    return (
      <div className="w-full max-w-full overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] p-3 shadow-sm dark:border-gray-700">
        {title ? (
          <h4 className="mb-2 text-sm font-semibold text-[var(--heading)]">{title}</h4>
        ) : null}
        <ChartEmptyState />
      </div>
    );
  }

  return (
    <div className="w-full max-w-full overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] p-3 shadow-sm dark:border-gray-700">
      {title ? (
        <h4 className="mb-2 text-sm font-semibold text-[var(--heading)]">{title}</h4>
      ) : null}
      <div className="h-[220px] w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <RechartsBarChart
            data={rows}
            margin={{ top: 8, right: 8, left: 4, bottom: xAxisLabel ? 28 : 8 }}
            onMouseMove={(st) => setHoverIdx(typeof st?.activeTooltipIndex === "number" ? st.activeTooltipIndex : null)}
            onMouseLeave={() => setHoverIdx(null)}
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={accent} stopOpacity={1} />
                <stop offset="100%" stopColor={accent} stopOpacity={0.65} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridColor} />
            <XAxis
              dataKey="label"
              tick={{ fill: tickColor, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              interval={0}
              angle={rows.length > 5 ? -25 : 0}
              textAnchor={rows.length > 5 ? "end" : "middle"}
              height={rows.length > 5 ? 56 : 32}
              label={
                xAxisLabel
                  ? {
                      value: xAxisLabel,
                      position: "insideBottom",
                      offset: -4,
                      fill: tickColor,
                      fontSize: 11,
                    }
                  : undefined
              }
            />
            <YAxis
              tick={{ fill: tickColor, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v) => formatChartValue(Number(v))}
              width={72}
              label={
                yAxisLabel
                  ? {
                      value: yAxisLabel,
                      angle: -90,
                      position: "insideLeft",
                      fill: tickColor,
                      fontSize: 11,
                    }
                  : undefined
              }
            />
            <Tooltip
              content={<BarTooltip color={accent} caption={yAxisLabel} />}
              cursor={{ fill: isDark ? "rgba(58,173,220,0.08)" : "rgba(4,102,150,0.06)", radius: 6 }}
              animationDuration={180}
              animationEasing="ease-out"
              wrapperStyle={{ outline: "none", zIndex: 30 }}
            />
            <Bar
              dataKey="value"
              fill={`url(#${gradId})`}
              radius={[6, 6, 0, 0]}
              maxBarSize={48}
              name="Value"
              animationDuration={700}
              animationEasing="ease-out"
            >
              {rows.map((r, i) => (
                <Cell
                  key={r.label}
                  fill={`url(#${gradId})`}
                  style={{
                    transition: "opacity 250ms ease",
                    opacity: hoverIdx == null || hoverIdx === i ? 1 : 0.6,
                  }}
                />
              ))}
            </Bar>
          </RechartsBarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
