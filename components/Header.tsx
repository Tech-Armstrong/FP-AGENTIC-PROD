"use client";

import Image from "next/image";
import type { ReactNode } from "react";
import { ThemeToggle } from "./ThemeToggle";

export function Header({
  eyebrow = "Investor workspace",
  title = "Client Dashboard",
  actions,
}: {
  eyebrow?: string;
  title?: string;
  /** Shown before the theme toggle. */
  actions?: ReactNode;
} = {}) {
  return (
    <header className="app-chrome sticky top-0 z-20 border-b border-border/80 bg-surface/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[90rem] items-center justify-between gap-4 px-5 sm:px-8 lg:px-10">
        <div className="flex min-w-0 items-center gap-4">
          {/* Navy wordmark in light mode; off-white wordmark (dark --heading) in dark mode. */}
          <span role="img" aria-label="Armstrong Invest" className="shrink-0">
            <Image
              src="/armstrong-invest-logo.svg"
              alt=""
              width={1393}
              height={231}
              className="h-9 w-auto sm:h-10 dark:hidden"
              priority
            />
            <Image
              src="/armstrong-invest-logo-dark.svg"
              alt=""
              width={1393}
              height={231}
              className="hidden h-9 w-auto sm:h-10 dark:block"
              priority
            />
          </span>
          <div className="hidden min-w-0 border-l border-border pl-4 md:block">
            <p className="text-micro text-[10px] font-medium uppercase leading-none tracking-[0.14em]">
              {eyebrow}
            </p>
            <h1 className="mt-1 text-[15px] font-semibold leading-tight text-heading">
              {title}
            </h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {actions}
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
