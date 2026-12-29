"use client";

import { useMemo, useState } from "react";
import { useTheme } from "next-themes";
import { z } from "zod";
import {
  Cell,
  Legend,
  Pie,
  PieChart as RechartsPieChart,
  ResponsiveContainer,
  Sector,
  Tooltip,
  type TooltipProps,
} from "recharts";
import { ChartTooltipCard } from "@/components/ui/ChartTooltip";
import { chartDatumSchema } from "./BarChart";
import { formatChartValue, getChartPalette } from "@/lib/chartTools";
import { ChartEmptyState } from "./ChartToolShell";

/** Zod schema for useComponent — must match agent tool args. */
export const PieChartProps = z.object({
  title: z.string().optional(),
  data: z.array(chartDatumSchema),
});

export type PieChartComponentProps = z.infer<typeof PieChartProps>;

const RADIAN = Math.PI / 180;

function renderPercentLabel(props: {
  cx?: number;
  cy?: number;
  midAngle?: number;
  innerRadius?: number;
  outerRadius?: number;
  percent?: number;
}) {
  const {
    cx = 0,
    cy = 0,
    midAngle = 0,
    innerRadius = 0,
    outerRadius = 0,
    percent = 0,
  } = props;
  if (percent < 0.06) return null;
  const radius =
    Number(innerRadius) + (Number(outerRadius) - Number(innerRadius)) * 0.55;
  const x = cx + radius * Math.cos(-midAngle * RADIAN);
  const y = cy + radius * Math.sin(-midAngle * RADIAN);
  return (
    <text
      x={x}
      y={y}
      fill="white"
      textAnchor="middle"
      dominantBaseline="central"
      fontSize={11}
      fontWeight={600}
    >
      {`${(percent * 100).toFixed(0)}%`}
    </text>
  );
}

type PieRow = { name: string; value: number; fill: string };

/** Hovered slice: pushed out a little and given a soft halo ring. */
function renderActiveSlice(props: {
  cx?: number; cy?: number; innerRadius?: number; outerRadius?: number;
  startAngle?: number; endAngle?: number; fill?: string;
}) {
  const { cx = 0, cy = 0, innerRadius = 0, outerRadius = 0, startAngle = 0, endAngle = 0, fill } = props;
  return (
    <g>
      <Sector cx={cx} cy={cy} innerRadius={innerRadius} outerRadius={outerRadius + 4}
        startAngle={startAngle} endAngle={endAngle} fill={fill} cornerRadius={3} />

    </g>
  );
}

function PieTooltip({ active, payload, total }: TooltipProps<number, string> & { total: number }) {
  const row = active && payload?.length ? (payload[0].payload as PieRow) : null;
  if (!row) return null;
  return (
    <ChartTooltipCard
      key={row.name}
      label={row.name}
      value={formatChartValue(row.value)}
      color={row.fill}
      share={total > 0 ? row.value / total : null}
    />
  );
}

export function PieChart({ title, data }: PieChartComponentProps) {
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const palette = getChartPalette(isDark);

  const rows = useMemo(() => {
    const valid = (data ?? []).filter(
      (d) => d && typeof d.label === "string" && Number.isFinite(d.value) && d.value > 0,
    );
    if (!valid.length) return [];
    return valid.map((d, i): PieRow => ({ name: d.label, value: d.value, fill: palette[i % palette.length] }));
  }, [data, palette]);
  const total = rows.reduce((sum, r) => sum + r.value, 0);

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
      <div className="h-[240px] w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <RechartsPieChart>
            <Pie
              data={rows}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="45%"
              innerRadius="52%"
              outerRadius="78%"
              paddingAngle={2}
              label={renderPercentLabel}
              labelLine={false}
              activeIndex={activeIdx ?? undefined}
              activeShape={renderActiveSlice}
              onMouseEnter={(_, i) => setActiveIdx(i)}
              onMouseLeave={() => setActiveIdx(null)}
              animationDuration={700}
              animationEasing="ease-out"
            >
              {rows.map((r, i) => (
                <Cell
                  key={`cell-${i}`}
                  fill={r.fill}
                  stroke="var(--surface)"
                  strokeWidth={2}
                  style={{
                    cursor: "pointer",
                    outline: "none",
                    transition: "opacity 250ms ease",
                    opacity: activeIdx == null || activeIdx === i ? 1 : 0.55,
                  }}
                />
              ))}
            </Pie>
            <Tooltip
              content={<PieTooltip total={total} />}
              cursor={false}
              animationDuration={180}
              animationEasing="ease-out"
              wrapperStyle={{ outline: "none", zIndex: 30 }}
            />
            <Legend
              layout="horizontal"
              verticalAlign="bottom"
              align="center"
              iconType="circle"
              iconSize={8}
              formatter={(value) => (
                <span style={{ color: isDark ? "#9ba1b4" : "#6c7289", fontSize: "0.75rem" }}>
                  {value}
                </span>
              )}
            />
          </RechartsPieChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
