"use client";

import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ClipboardText, FileXls, LinkSimple, Microphone, type Icon } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

/** Ways to bring a new client in, on the empty dashboard. Meeting and Excel are placeholders for now. */

const ACTION =
  "inline-flex cursor-pointer disabled:cursor-not-allowed items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors";

function Card({
  icon: Icon,
  title,
  text,
  soon,
  children,
}: {
  icon: Icon;
  title: string;
  text: string;
  soon?: boolean;
  children: ReactNode;
}) {
  return (
    <li className="flex flex-col rounded-xl border border-border bg-canvas/60 px-4 py-3.5">
      <div className="flex items-start justify-between gap-2">
        <Icon size={20} weight="duotone" className="text-blue-700 dark:text-blue-300" />
        {soon && (
          <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Soon
          </span>
        )}
      </div>
      <p className="mt-2 text-sm font-semibold text-heading">{title}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{text}</p>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">{children}</div>
    </li>
  );
}

export function IntakeStartCards() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [sheet, setSheet] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const copyLink = () => {
    void navigator.clipboard.writeText(`${window.location.origin}/intake?for=client`).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <ul className="mt-9 grid max-w-3xl gap-3 sm:grid-cols-3">
      <Card icon={Microphone} title="Record meeting" text="Capture the client conversation" soon>
        <button type="button" disabled className={cn(ACTION, "cursor-not-allowed bg-muted text-muted-foreground")}>
          Start recording
        </button>
      </Card>

      <Card icon={FileXls} title="Upload Excel" text="Import a filled input sheet" soon>
        <input
          ref={fileRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          className="hidden"
          onChange={(e) => {
            setSheet(e.target.files?.[0]?.name ?? null);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className={cn(ACTION, "border border-border bg-surface text-body hover:text-heading")}
        >
          Choose file
        </button>
        {sheet && (
          <p className="w-full truncate text-[11px] text-muted-foreground" title={sheet}>
            {sheet}: import isn&apos;t available yet.
          </p>
        )}
      </Card>

      <Card icon={ClipboardText} title="Fill / share form" text="Enter details or send the client a link">
        <Link href="/intake" target="_blank" rel="noopener" className={cn(ACTION, "bg-brand text-brand-foreground hover:bg-brand-hover")}>
          Fill form
        </Link>
        <button
          type="button"
          onClick={copyLink}
          className={cn(ACTION, "border border-border bg-surface text-body hover:text-heading")}
        >
          <LinkSimple size={14} aria-hidden />
          {copied ? "Copied" : "Share link"}
        </button>
      </Card>
    </ul>
  );
}
