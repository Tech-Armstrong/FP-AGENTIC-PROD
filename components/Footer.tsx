"use client";

export function Footer() {
  return (
    <footer className="app-chrome border-t border-border bg-surface/70 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[90rem] items-center gap-3 px-5 py-5 sm:px-8 lg:px-10">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/armstrong-mark.svg" alt="" aria-hidden className="h-5 w-5" />
        <p className="text-xs text-muted-foreground">
          <span className="font-semibold text-heading">Armstrong Invest</span> - Research that Empowers
        </p>
      </div>
    </footer>
  );
}
