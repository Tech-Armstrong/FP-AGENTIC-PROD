"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Shared dialog frame: frosted ink backdrop that fades in, and a surface card that rises in
 * with the brand hairline across the top. Used by every blocking dialog so they read as one family.
 */
export function ModalShell({
  labelledBy,
  children,
  className,
}: {
  labelledBy: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className="modal-backdrop-enter fixed inset-0 z-[100] flex items-center justify-center bg-ink-900/20 p-4 backdrop-blur-[3px] dark:bg-black/45"
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
    >
      <div
        className={cn(
          "modal-card-enter relative w-full overflow-hidden rounded-2xl border border-border/80 bg-surface shadow-[0_18px_48px_-24px_rgba(11,14,30,0.28)] dark:shadow-[0_18px_48px_-24px_rgba(0,0,0,0.6)]",
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}

/** Eyebrow label used at the top of dialogs and cards. */
export function ModalEyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-blue-700 dark:text-blue-300">
      {children}
    </p>
  );
}

export const BTN_PRIMARY =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-blue-600 dark:hover:bg-blue-500";

export const BTN_SECONDARY =
  "inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold text-body transition-colors hover:bg-canvas hover:text-heading disabled:cursor-not-allowed disabled:opacity-50";
