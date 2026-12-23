"use client";

import { cn } from "@/lib/utils";

/**
 * Hover label shared by every chart: a quiet two-line card — the part's name, then its value
 * and share. Fades up gently each time the hovered part changes (keyed on the label by the caller).
 */
export function ChartTooltipCard({
  label,
  value,
  color,
  share,
  caption,
  className,
}: {
  label: string;
  value: string;
  color?: string;
  /** 0–1 share of the total, if it makes sense for this chart. */
  share?: number | null;
  caption?: string;
  className?: string;
}) {
  const pct = share != null && Number.isFinite(share) ? Math.max(0, Math.min(1, share)) : null;
  return (
    <div
      className={cn(
        "chart-tip-enter pointer-events-none max-w-[240px] rounded-lg border border-border bg-surface px-2.5 py-1.5 text-left shadow-elevation-md",
        className,
      )}
    >
      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        {color ? <span className="h-2 w-2 shrink-0 rounded-[3px]" style={{ background: color }} /> : null}
        <span className="truncate">{label}</span>
      </div>
      <div className="figure mt-0.5 flex items-baseline gap-1.5 whitespace-nowrap">
        <span className="text-[13px] font-semibold text-heading">{value}</span>
        {pct != null ? <span className="text-[11px] text-muted-foreground">{(pct * 100).toFixed(1)}%</span> : null}
      </div>
      {caption ? <p className="text-[10px] text-muted-foreground">{caption}</p> : null}
    </div>
  );
}
