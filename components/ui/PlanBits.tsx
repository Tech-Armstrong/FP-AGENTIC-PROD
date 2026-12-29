import type { CSSProperties, ReactNode } from "react";
import type { Icon } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

/** Building blocks shared by the plan review's Goals, Policies and Cashflow sections. */

export function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("rounded-xl border border-border bg-surface p-5", className)}>{children}</div>;
}

export function Caption({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground", className)}>{children}</p>;
}

export function Tile({ icon: IconCmp, label, value, sub, tone }: {
  icon: Icon;
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "good" | "bad";
}) {
  return (
    <div className="rounded-lg bg-canvas px-4 py-3">
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <IconCmp size={14} weight="duotone" aria-hidden />
        {label}
      </p>
      <p
        className={cn(
          "figure mt-1 text-lg font-semibold text-heading",
          tone === "good" && "text-green-700 dark:text-green-300",
          tone === "bad" && "text-red-600 dark:text-red-400",
        )}
      >
        {value}
      </p>
      {sub ? <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

export function Note({ label = "Advisor comment", children }: { label?: string; children?: ReactNode }) {
  if (!children) return null;
  return (
    <div className="rounded-lg bg-canvas px-4 py-3">
      <Caption className="text-[10px]">{label}</Caption>
      <p className="mt-1 text-sm leading-relaxed text-body">{children}</p>
    </div>
  );
}

/** Categorical slots (dataviz default palette, validated light / dark), used in fixed order. */
export const SLOTS: [string, string][] = [
  ["#257de0", "#338ced"],
  ["#f47230", "#e76624"],
  ["#00b894", "#00a888"],
  ["#f2a600", "#d28e05"],
  ["#ee7fac", "#e24d8b"],
  ["#008a17", "#0aac23"],
  ["#6a4ce2", "#9887ef"],
  ["#ec4647", "#eb6263"],
];

/** CSS variables for a slot: use with bg-[var(--c)] dark:bg-[var(--cd)] (or fill-/stroke-). */
export const swatch = (i: number) => {
  const [light, dark] = SLOTS[((i % SLOTS.length) + SLOTS.length) % SLOTS.length];
  return { "--c": light, "--cd": dark } as CSSProperties;
};

export const inr = (n: number | null | undefined) =>
  n == null ? "—" : `${n < 0 ? "-" : ""}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`;

export const short = (n: number | null | undefined) => {
  if (n == null) return "—";
  const a = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(1)} L`;
  return inr(n);
};
