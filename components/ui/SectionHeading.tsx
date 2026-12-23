"use client";

import type { ReactNode } from "react";
import {
  Baby,
  Bank,
  Briefcase,
  Buildings,
  ChartBar,
  ChartLineUp,
  Coins,
  Cpu,
  FirstAid,
  Flag,
  GraduationCap,
  HandCoins,
  HouseLine,
  IdentificationCard,
  Lifebuoy,
  LockKey,
  Scales,
  Scroll,
  ShieldCheck,
  SquaresFour,
  Users,
  Vault,
  type Icon,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

export type { Icon };
export type Tone = "blue" | "green" | "navy" | "muted";

/** Flat tinted tile: one quiet colour field, a hairline ring, a duotone glyph. No gloss, no glow. */
const TILE: Record<Tone, string> = {
  blue: "bg-blue-50 text-blue-700 ring-blue-100 dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-900",
  green: "bg-green-50 text-green-700 ring-green-100 dark:bg-green-950/60 dark:text-green-300 dark:ring-green-900",
  navy: "bg-navy-50 text-navy-700 ring-navy-100 dark:bg-navy-950/70 dark:text-navy-200 dark:ring-navy-900",
  muted: "bg-transparent text-ink-500 ring-transparent dark:text-ink-400",
};

export function IconTile({
  icon: IconCmp,
  tone = "blue",
  size = "md",
  className,
}: {
  icon: Icon;
  tone?: Tone;
  size?: "sm" | "md";
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center ring-1 ring-inset transition-colors duration-200",
        size === "md" ? "h-8 w-8 rounded-lg" : "h-6 w-6 rounded-md",
        TILE[tone],
        className,
      )}
    >
      <IconCmp size={size === "md" ? 18 : 15} weight="duotone" />
    </span>
  );
}

/** Section name → icon + tone. Matched on the visible title, so every section gets a meaningful glyph. */
const TITLE_ICONS: [RegExp, Icon, Tone][] = [
  [/personal/i, IdentificationCard, "navy"],
  [/spouse investments/i, Briefcase, "blue"],
  [/retirement|provident|\bpf\b|epf|ppf|nps/i, Bank, "blue"],
  [/mutual fund/i, ChartLineUp, "green"],
  [/equity/i, ChartBar, "green"],
  [/reit/i, Buildings, "blue"],
  [/real estate|property/i, HouseLine, "blue"],
  [/pms|aif/i, Briefcase, "navy"],
  [/fixed deposit|\bfd\b/i, Vault, "blue"],
  [/bond/i, Scroll, "navy"],
  [/esop/i, Cpu, "green"],
  [/rsu/i, Coins, "green"],
  [/ulip/i, ShieldCheck, "navy"],
  [/\blic\b/i, LockKey, "navy"],
  [/life insurance/i, Lifebuoy, "navy"],
  [/medical|health/i, FirstAid, "navy"],
  [/children|kids/i, Baby, "green"],
  [/ssy|sukanya/i, HandCoins, "green"],
  [/education/i, GraduationCap, "green"],
  [/liabilit|loan/i, Scales, "navy"],
  [/goal/i, Flag, "green"],
  [/family|members/i, Users, "navy"],
];

function iconForTitle(text: string): [Icon, Tone] {
  const hit = TITLE_ICONS.find(([re]) => re.test(text));
  return hit ? [hit[1], hit[2]] : [SquaresFour, "blue"];
}

/** Section heading used across the dashboard: icon tile, title, and a hairline to the right edge. */
export function SectionTitle({
  icon,
  tone,
  children,
  className,
}: {
  icon?: Icon;
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  const [fallbackIcon, fallbackTone] = iconForTitle(typeof children === "string" ? children : "");
  return (
    <div className={cn("mb-3 mt-8 flex items-center gap-3 first:mt-0", className)}>
      <IconTile icon={icon ?? fallbackIcon} tone={tone ?? fallbackTone} />
      <h3 className="text-[0.95rem] font-semibold tracking-[-0.01em] text-heading">{children}</h3>
      <span className="h-px flex-1 bg-gradient-to-r from-border to-transparent" aria-hidden />
    </div>
  );
}

/** Drop-in for the old emoji `SectionLabel`: the emoji prop is ignored; the icon comes from the title. */
export function SectionLabel({ text }: { icon?: string; text: string }) {
  const [IconCmp, tone] = iconForTitle(text);
  return (
    <SectionTitle icon={IconCmp} tone={tone}>
      {text}
    </SectionTitle>
  );
}
