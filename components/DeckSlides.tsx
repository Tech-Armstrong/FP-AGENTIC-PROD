"use client";

import type { ReactNode } from "react";
import {
  Bank,
  Briefcase,
  ChartBar,
  ChartLineUp,
  CheckSquare,
  CoinVertical,
  Gauge,
  GraduationCap,
  HandCoins,
  Handshake,
  HeartStraight,
  Info,
  ListChecks,
  MapTrifold,
  Path,
  PiggyBank,
  Scroll,
  ShieldCheck,
  Stack,
  Target,
  TrendUp,
  Umbrella,
  Vault,
  Wallet,
  type Icon,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { SectionTitle, type Tone } from "./ui/SectionHeading";
import { NavSection } from "./ui/SectionNavigator";

/** One page of the client deck: template slide number, its text values and table rows. */
export type DeckSlide = {
  n: number;
  t: Record<string, string>;
  rows: Record<string, Record<string, string>[]>;
  cont?: boolean;
};

const DASH = "—";

/* ── money parsing, for bar widths only ─────────────────────── */
function rupees(v: string | undefined): number {
  if (!v) return 0;
  const s = v.replace(/[₹,\s]/g, "");
  const n = parseFloat(s);
  if (!Number.isFinite(n)) return 0;
  if (/cr/i.test(s)) return n * 1e7;
  if (/l(akh)?/i.test(s)) return n * 1e5;
  return n;
}

/* ── building blocks ────────────────────────────────────────── */
function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("rounded-xl border border-border bg-surface p-5", className)}>{children}</div>;
}

function Caption({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground", className)}>{children}</p>;
}

function Headline({ children }: { children?: string }) {
  if (!children) return null;
  return <p className="mb-4 font-display text-lg font-semibold leading-snug tracking-[-0.01em] text-heading">{children}</p>;
}

function Lead({ children }: { children?: string }) {
  if (!children) return null;
  return <p className="mb-4 max-w-3xl text-[0.95rem] leading-relaxed text-body">{children}</p>;
}

function Comment({ children, label = "Advisor comment" }: { children?: string; label?: string }) {
  if (!children) return null;
  return (
    <div className="mt-4 rounded-lg bg-canvas px-4 py-3">
      <Caption className="text-[10px]">{label}</Caption>
      <p className="mt-1 text-sm leading-relaxed text-body">{children}</p>
    </div>
  );
}

type Stat = { label: string; value?: string; note?: string; tone?: "good" | "bad" | "accent" };

function Stats({ items, cols = 4 }: { items: Stat[]; cols?: 2 | 3 | 4 }) {
  const shown = items.filter((s) => s.value);
  if (!shown.length) return null;
  return (
    <div
      className={cn(
        "grid gap-3",
        cols === 2 && "sm:grid-cols-2",
        cols === 3 && "sm:grid-cols-3",
        cols === 4 && "grid-cols-2 lg:grid-cols-4",
      )}
    >
      {shown.map((s) => (
        <div
          key={s.label}
          className={cn(
            "rounded-xl border px-4 py-3",
            s.tone === "accent"
              ? "border-blue-100 bg-blue-50/70 dark:border-blue-900 dark:bg-blue-950/40"
              : s.tone === "good"
                ? "border-green-100 bg-green-50/70 dark:border-green-900 dark:bg-green-950/40"
                : s.tone === "bad"
                  ? "border-red-100 bg-red-50/60 dark:border-red-900 dark:bg-red-950/30"
                  : "border-border bg-surface",
          )}
        >
          <p className="text-xs font-medium text-muted-foreground">{s.label}</p>
          <p className="figure mt-1 text-lg font-semibold leading-tight text-heading">{s.value}</p>
          {s.note ? <p className="mt-0.5 text-xs text-muted-foreground">{s.note}</p> : null}
        </div>
      ))}
    </div>
  );
}

function KV({ title, items }: { title?: string; items: [string, string | undefined][] }) {
  const shown = items.filter(([, v]) => v);
  if (!shown.length) return null;
  return (
    <Panel>
      {title ? <Caption>{title}</Caption> : null}
      <dl className={cn("divide-y divide-border", title && "mt-2")}>
        {shown.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-4 py-2 text-sm">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="figure text-right font-medium text-heading">{value}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

function Table({
  rows,
  cols,
  total,
}: {
  rows?: Record<string, string>[];
  cols: { key: string; label: string; num?: boolean }[];
  total?: (string | undefined)[];
}) {
  if (!rows?.length) return null;
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full min-w-[520px] text-sm">
        <thead>
          <tr className="border-b border-border bg-canvas/70 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            {cols.map((c) => (
              <th key={c.key} className={cn("px-4 py-2.5", c.num && "text-right")}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((r, i) => (
            <tr key={i}>
              {cols.map((c, j) => (
                <td key={c.key} className={cn("px-4 py-2.5", c.num ? "figure text-right text-body" : j === 0 ? "font-medium text-heading" : "text-body")}>
                  {r[c.key] || DASH}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {total ? (
          <tfoot>
            <tr className="border-t border-border bg-canvas/50 font-semibold text-heading">
              {total.map((v, i) => (
                <td key={i} className={cn("px-4 py-2.5", cols[i]?.num && "figure text-right")}>
                  {v ?? ""}
                </td>
              ))}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}

function Bars({ rows, labelKey = "label", valueKey = "value", tone = "blue" }: {
  rows?: Record<string, string>[];
  labelKey?: string;
  valueKey?: string;
  tone?: "blue" | "green" | "navy";
}) {
  if (!rows?.length) return null;
  const max = Math.max(1, ...rows.map((r) => rupees(r[valueKey])));
  const fill = tone === "green" ? "bg-green-500" : tone === "navy" ? "bg-navy-800 dark:bg-blue-300" : "bg-blue-600 dark:bg-blue-400";
  return (
    <ul className="space-y-3">
      {rows.map((r, i) => (
        <li key={i}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-medium text-heading">{r[labelKey]}</span>
            <span className="figure shrink-0 font-semibold text-heading">{r[valueKey] || DASH}</span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
            <div className={cn("h-full rounded-full", fill)} style={{ width: `${Math.max(2, (rupees(r[valueKey]) / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Steps({ items }: { items: { title?: string; desc?: string; extra?: string }[] }) {
  const shown = items.filter((x) => x.title || x.desc);
  if (!shown.length) return null;
  return (
    <ol className="grid gap-3 md:grid-cols-2">
      {shown.map((x, i) => (
        <li key={i} className="flex gap-3 rounded-xl border border-border bg-surface p-4">
          <span className="figure flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-xs font-bold text-blue-800 dark:bg-blue-950/60 dark:text-blue-200">
            {String(i + 1).padStart(2, "0")}
          </span>
          <div className="min-w-0">
            {x.title ? <p className="text-sm font-semibold text-heading">{x.title}</p> : null}
            {x.desc ? <p className="mt-0.5 text-sm leading-relaxed text-body">{x.desc}</p> : null}
            {x.extra ? <p className="mt-1.5 text-xs font-medium text-green-700 dark:text-green-400">{x.extra}</p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Funding sources of a goal: label, terms and value, totalled to the corpus. */
function Sources({ t, prefix, max }: { t: Record<string, string>; prefix: string; max: number }) {
  const items = Array.from({ length: max }, (_, i) => ({
    label: t[`${prefix}src${i + 1}_label`],
    terms: t[`${prefix}src${i + 1}_terms`],
    value: t[`${prefix}src${i + 1}_value`],
  })).filter((x) => x.label);
  if (!items.length) return null;
  return (
    <ul className="divide-y divide-border">
      {items.map((x, i) => (
        <li key={i} className="flex items-start justify-between gap-4 py-2.5">
          <div className="min-w-0">
            <p className="text-sm font-medium text-heading">{x.label}</p>
            {x.terms ? <p className="text-xs text-muted-foreground">{x.terms}</p> : null}
          </div>
          <span className="figure shrink-0 whitespace-nowrap text-sm font-semibold text-heading">{x.value || DASH}</span>
        </li>
      ))}
    </ul>
  );
}

/** Goal pages (one per goal, and the marriage goal): target, how it is funded, what is left. */
function GoalSlide({ t, p }: { t: Record<string, string>; p: string }) {
  const g = (k: string) => t[`${p}${k}`];
  return (
    <>
      <Lead>{g("intro")}</Lead>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <KV
          title="The target"
          items={[
            [g("cost_label") || "Cost today", g("cost_today")],
            [g("inflation_label") || "Inflation assumed", g("inflation")],
            ["Years to goal", g("years_left")],
            [`Required in ${g("year") ?? ""}`.trim(), g("future_cost")],
            ["Contributions end", g("contributions_end")],
          ]}
        />
        <Panel>
          <Caption>How we get there</Caption>
          <div className="mt-1">
            <Sources t={t} prefix={p} max={4} />
          </div>
          <div className="mt-3 flex items-center justify-between rounded-lg bg-green-50 px-4 py-2.5 dark:bg-green-950/40">
            <span className="text-sm font-medium text-green-900 dark:text-green-200">Corpus available{g("year") ? ` in ${g("year")}` : ""}</span>
            <span className="figure font-semibold text-green-900 dark:text-green-200">{g("corpus") || DASH}</span>
          </div>
          {g("margin") ? <p className="mt-2 text-right text-xs text-muted-foreground">{g("margin")}</p> : null}
          {g("redirect_label") ? (
            <p className="mt-2 text-xs text-muted-foreground">
              {g("redirect_label")} <span className="font-medium text-body">{g("redirect_to")}</span>
            </p>
          ) : null}
        </Panel>
      </div>
      <Comment>{g("comment")}</Comment>
    </>
  );
}

/** Education pages: one panel per child, then the combined position. */
function EducationSlide({ t, rows, p }: { t: Record<string, string>; rows?: Record<string, string>[]; p: "ug" | "pg" }) {
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        {(rows ?? []).map((r, i) => (
          <Panel key={i}>
            <div className="flex items-baseline justify-between gap-3">
              <p className="font-semibold capitalize text-heading">{(r.child || "").toLowerCase()}</p>
              <span className="figure rounded bg-blue-50 px-1.5 py-0.5 text-xs font-semibold text-blue-800 dark:bg-blue-950/60 dark:text-blue-200">{r.year}</span>
            </div>
            <p className="figure mt-2 text-2xl font-semibold text-heading">{r.target || DASH}</p>
            {r.basis ? <p className="mt-0.5 text-xs text-muted-foreground">{r.basis}</p> : null}
            <ul className="mt-3 divide-y divide-border border-t border-border">
              {[1, 2, 3, 4]
                .map((k) => ({ label: r[`src${k}_label`], value: r[`src${k}_value`] }))
                .filter((x) => x.label)
                .map((x, k) => (
                  <li key={k} className="flex justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0 text-body">{x.label}</span>
                    <span className="figure shrink-0 whitespace-nowrap font-medium text-heading">{x.value}</span>
                  </li>
                ))}
            </ul>
            <div className="mt-2 flex justify-between border-t border-border pt-2 text-sm">
              <span className="font-medium text-heading">Corpus by {r.year}</span>
              <span className="figure font-semibold text-heading">{r.corpus || DASH}</span>
            </div>
            {r.note ? <p className="mt-1.5 text-xs text-muted-foreground">{r.note}</p> : null}
          </Panel>
        ))}
      </div>
      <div className="mt-4">
        <Stats
          cols={3}
          items={[
            { label: "Combined requirement", value: t[`${p}_combined_required`] },
            { label: "Combined corpus", value: t[`${p}_combined_corpus`], tone: "good" },
            { label: "Monthly commitment", value: t[`${p}_monthly`] },
          ]}
        />
      </div>
      <Comment>{t[`${p}_comment`]}</Comment>
    </>
  );
}

/** Retirement asset pages (PF, PPF, direct equity, NPS). */
function RetirementAsset({ t, p, stats, bars }: { t: Record<string, string>; p: string; stats: Stat[]; bars?: boolean }) {
  const barRows = bars
    ? [1, 2, 3, 4, 5, 6]
        .map((i) => ({ label: t[`${p}_bar_${i}_year`], value: t[`${p}_bar_${i}_value`] ?? t[`${p}_bar_${i}_total`] }))
        .filter((r) => r.label && r.value)
    : [];
  return (
    <>
      <Lead>{t[`${p}_description`]}</Lead>
      <Stats items={stats} />
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {barRows.length ? (
          <Panel>
            <Caption>Balance{t.asset_horizon_year ? ` to ${t.asset_horizon_year}` : ""}</Caption>
            <div className="mt-3">
              <Bars rows={barRows} tone="navy" />
            </div>
          </Panel>
        ) : null}
        <div className="space-y-4">
          {t[`${p}_value_at_retirement`] ? (
            <Panel className="border-green-100 bg-green-50/60 dark:border-green-900 dark:bg-green-950/30">
              <Caption>Value at retirement</Caption>
              <p className="figure mt-1 text-2xl font-semibold text-heading">{t[`${p}_value_at_retirement`]}</p>
              {t[`${p}_value_note`] ? <p className="text-xs text-muted-foreground">{t[`${p}_value_note`]}</p> : null}
            </Panel>
          ) : null}
          {t[`${p}_recommendation`] ? (
            <Panel>
              <Caption>Our recommendation</Caption>
              <p className="mt-1 text-sm leading-relaxed text-body">{t[`${p}_recommendation`]}</p>
            </Panel>
          ) : null}
        </div>
      </div>
      <Comment>{t[`${p}_comment`]}</Comment>
    </>
  );
}

/** Any slide without its own layout: its figures as a grid and its sentences as text. */
function Fallback({ t }: { t: Record<string, string> }) {
  const entries = Object.entries(t);
  const sentences = entries.filter(([, v]) => v.length > 60);
  const figures = entries.filter(([, v]) => v.length <= 60);
  const human = (k: string) => k.replace(/^loan_1_/, "").replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
  return (
    <>
      {sentences.map(([k, v]) => (
        <Lead key={k}>{v}</Lead>
      ))}
      <Stats items={figures.map(([k, v]) => ({ label: human(k), value: v }))} />
    </>
  );
}

/* ── slide specs ─────────────────────────────────────────────── */

type Spec = {
  group: string;
  icon: Icon;
  tone?: Tone;
  label: (s: DeckSlide) => string;
  render: (s: DeckSlide) => ReactNode;
};

const COVER_STATUS = (v?: string) => v || DASH;

const SPECS: Record<number, Spec> = {
  6: {
    group: "Assets", icon: Stack, label: () => "Asset buckets",
    render: ({ t }) => (
      <div className="grid gap-4 md:grid-cols-3">
        {([
          ["Fixed assets", "fixed", "Real estate and other property. A large share limits flexibility and growth."],
          ["Liquid assets", "liquid", "Mutual funds, direct equity, FDs and gold. The share needed depends on goal timelines."],
          ["Retirement assets", "retirement", t.bucket_retirement_desc],
        ] as const).map(([title, k, desc]) => (
          <Panel key={k}>
            <div className="flex items-baseline justify-between">
              <p className="font-semibold text-heading">{title}</p>
              <span className="figure text-lg font-semibold text-blue-700 dark:text-blue-300">{t[`bucket_${k}_pct`] || DASH}</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-blue-600 dark:bg-blue-400" style={{ width: `${parseFloat(t[`bucket_${k}_pct`] || "0")}%` }} />
            </div>
            <p className="figure mt-3 text-xl font-semibold text-heading">{t[`bucket_${k}_value`] || DASH}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{desc}</p>
          </Panel>
        ))}
      </div>
    ),
  },
  7: {
    group: "Client snapshot", icon: Gauge, label: () => "Financial health",
    render: ({ t }) => {
      const score = parseFloat(t.health_score || "0");
      return (
        <div className="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
          <Panel className="flex flex-col items-center justify-center text-center">
            <div className="relative h-32 w-32">
              <svg viewBox="0 0 36 36" className="h-full w-full -rotate-90">
                <circle cx="18" cy="18" r="15.9" fill="none" className="stroke-muted" strokeWidth="3" />
                <circle
                  cx="18" cy="18" r="15.9" fill="none" strokeWidth="3" strokeLinecap="round"
                  className={score >= 75 ? "stroke-green-500" : score >= 55 ? "stroke-amber-400" : "stroke-red-500"}
                  strokeDasharray={`${score} 100`}
                />
              </svg>
              <span className="figure absolute inset-0 flex items-center justify-center text-2xl font-semibold text-heading">{t.health_score || DASH}</span>
            </div>
            <Caption className="mt-2">Health score</Caption>
          </Panel>
          <div>
            <Lead>{t.health_summary}</Lead>
            <Stats
              items={[
                { label: "Savings rate", value: t.savings_pct },
                { label: "Emergency reserve", value: t.emergency_reserve },
                { label: "Debt to income", value: t.emis_pct },
                { label: "Gross monthly income", value: t.gross_monthly_income_short },
              ]}
            />
          </div>
        </div>
      );
    },
  },
  20: {
    group: "Assets", icon: Vault, label: (s) => `Fixed deposits${s.cont ? " (cont.)" : ""}`,
    render: ({ t, rows }) => (
      <>
        <Table
          rows={rows.fd}
          cols={[{ key: "issuer", label: "Bank / issuer" }, { key: "amount", label: "Amount", num: true }, { key: "rate", label: "Rate", num: true }, { key: "maturity", label: "Maturity" }, { key: "remarks", label: "Remarks" }]}
          total={t.fd_total ? ["Total", t.fd_total, t.fd_avg_rate ? `${t.fd_avg_rate} avg` : "", "", ""] : undefined}
        />
        <Comment>{t.fd_comment}</Comment>
      </>
    ),
  },
  8: {
    group: "Liabilities", icon: Bank, label: ({ t }) => t.loan_1_name || "Loan",
    render: ({ t }) => <LoanSlide t={t} k="1" />,
  },
  9: {
    group: "Liabilities", icon: Bank, label: ({ t }) => t.loan_2_name || "Other loan",
    render: ({ t }) => <LoanSlide t={t} k="2" />,
  },
  21: { group: "Liabilities", icon: Vault, label: () => "Funding the prepayment", render: ({ t }) => (
    <>
      <Headline>{t.prepay_funding_headline}</Headline>
      <Stats cols={3} items={[
        { label: "Stays as emergency reserve", value: t.deposit_reserve_amount, note: t.deposit_reserve_note },
        { label: "Prepays the home loan", value: t.deposit_prepay_amount, note: t.deposit_prepay_note, tone: "accent" },
        { label: "Moves to retirement", value: t.deposit_retirement_amount, note: t.deposit_retirement_note },
      ]} />
      <Comment>{t.prepay_funding_comment}</Comment>
    </>
  ) },
  22: { group: "Liabilities", icon: Path, label: () => "Closing the home loan", render: ({ t }) => (
    <>
      <Lead>{t.home_loan_section_intro}</Lead>
      <Stats cols={2} items={[{ label: "Interest saved", value: t.loan_1_interest_saved_short, tone: "good" }, { label: "Tenure reduced", value: t.loan_1_years_saved }]} />
    </>
  ) },
  23: { group: "Liabilities", icon: Path, label: () => "Life of the loan", render: ({ t }) => (
    <><Headline>{t.loan_life_headline}</Headline><Fallback t={Object.fromEntries(Object.entries(t).filter(([k]) => k !== "loan_life_headline"))} /></>
  ) },
  24: { group: "Liabilities", icon: ChartBar, label: () => "Where the EMI goes", render: ({ t }) => (
    <>
      <Headline>{t.emi_split_headline}</Headline>
      <Stats cols={3} items={[
        { label: "Of the EMI is interest today", value: t.emi_interest_share, note: t.emi_interest_note },
        { label: "Year the split flips", value: t.emi_crossover_year, note: t.emi_crossover_note },
        { label: `Flip with prepayment`, value: t.emi_crossover_year_prepaid, note: t.emi_prepay_note },
      ]} />
      <Comment>{t.emi_split_comment}</Comment>
    </>
  ) },
  25: { group: "Liabilities", icon: TrendUp, label: () => "Impact of prepayment", render: ({ t }) => (
    <>
      <Headline>{t.prepay_impact_headline}</Headline>
      <Stats cols={3} items={[
        { label: "Interest never paid", value: t.loan_1_interest_saved_short, note: t.prepay_return_note, tone: "good" },
        { label: "Of EMI removed", value: t.loan_1_years_saved, note: t.prepay_end_note },
        { label: `Freed a month from ${t.loan_1_new_closing_year ?? ""}`.trim(), value: t.loan_1_emi, note: "Re-tagged to the retirement SIP" },
      ]} />
      <Comment>{t.prepay_impact_comment}</Comment>
    </>
  ) },
  10: { group: "Goals", icon: Target, label: () => "Goals & cash-flow allocation", render: ({ t }) => (
    <>
      <Lead>{t.goals_section_intro}</Lead>
      <Stats cols={2} items={[{ label: "Monthly commitment", value: t.monthly_savings_short, tone: "accent" }, { label: "New saving required", value: t.new_saving_required, tone: /short/i.test(t.new_saving_required ?? "") ? "bad" : undefined }]} />
    </>
  ) },
  11: { group: "Goals", icon: MapTrifold, label: (s) => `Goals road-map${s.cont ? " (cont.)" : ""}`, render: ({ rows }) => (
    <ol className="relative grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {(rows.roadmap ?? []).map((r, i) => (
        <li key={i} className="relative rounded-xl border border-border bg-surface p-4">
          <div className="flex items-center justify-between">
            <span className="figure text-lg font-semibold text-blue-700 dark:text-blue-300">{r.year}</span>
            <span className="rounded bg-canvas px-1.5 py-0.5 text-[10.5px] font-semibold tracking-wide text-muted-foreground">{r.horizon}</span>
          </div>
          <p className="mt-2 text-sm font-semibold text-heading">{r.label}</p>
          <p className="figure mt-0.5 text-sm text-body">{r.amount}</p>
        </li>
      ))}
    </ol>
  ) },
  12: { group: "Goals", icon: Briefcase, label: (s) => `Investment allocation${s.cont ? " (cont.)" : ""}`, render: ({ t, rows }) => (
    <>
      <Table
        rows={rows.ia}
        cols={[{ key: "asset", label: "Financial asset" }, { key: "current", label: "Current value", num: true }, { key: "allocated", label: "Allocated", num: true }, { key: "monthly", label: "Monthly", num: true }, { key: "goals", label: "Goals" }]}
        total={t.ia_total_current ? ["Total", t.ia_total_current, t.ia_total_allocated, t.ia_total_monthly, ""] : undefined}
      />
      <Comment>{t.investment_allocation_comment}</Comment>
    </>
  ) },
  13: { group: "Cashflow", icon: CoinVertical, label: () => "SIP allocation", render: ({ t, rows }) => (
    <>
      <Stats cols={2} items={[{ label: "Total SIPs a month", value: t.monthly_savings, tone: "accent" }]} />
      <Panel className="mt-4"><Bars rows={rows.sip} valueKey="amount" /></Panel>
      <Comment>{t.sip_comment}</Comment>
    </>
  ) },
  14: { group: "Cashflow", icon: HandCoins, label: () => "Freed cash flows", render: ({ t, rows }) => (
    <>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Panel>
          <Caption>Redirected as they free up</Caption>
          <ol className="mt-2 divide-y divide-border">
            {(rows.freed ?? []).map((r, i) => (
              <li key={i} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="flex items-center gap-3">
                  <span className="figure rounded bg-blue-50 px-1.5 py-0.5 text-xs font-semibold text-blue-800 dark:bg-blue-950/60 dark:text-blue-200">{r.year}</span>
                  <span className="text-body">{r.event}</span>
                </span>
                <span className="figure font-semibold text-heading">{r.amount}</span>
              </li>
            ))}
          </ol>
        </Panel>
        <div className="grid content-start gap-3">
          <Stats cols={2} items={[
            { label: "Retirement SIP today", value: t.retirement_sip_today },
            { label: `Retirement SIP from ${t.retirement_sip_final_year ?? ""}`.trim(), value: t.retirement_sip_final, tone: "good" },
          ]} />
          <Stats cols={2} items={[{ label: "New saving required", value: t.new_saving_required, tone: /short/i.test(t.new_saving_required ?? "") ? "bad" : undefined }]} />
        </div>
      </div>
      <Comment>{t.freed_cashflow_comment}</Comment>
    </>
  ) },
  26: { group: "Goals", icon: Target, label: () => "Funding each goal", render: ({ t }) => (
    <>
      <Lead>{t.goals_funding_intro}</Lead>
      <Stats cols={2} items={[{ label: "First goal due", value: t.first_goal_year }, { label: "Last goal due", value: t.last_goal_year }]} />
    </>
  ) },
  27: { group: "Goals", icon: Target, label: ({ t }) => t.goal_name || "Goal", render: ({ t }) => <GoalSlide t={t} p="goal_" /> },
  29: { group: "Goals", icon: Target, label: ({ t }) => t.goal4_name || "Goal", render: ({ t }) => <GoalSlide t={t} p="goal4_" /> },
  30: { group: "Goals", icon: GraduationCap, label: () => "Undergraduate education", render: ({ t, rows }) => <EducationSlide t={t} rows={rows.ug} p="ug" /> },
  31: { group: "Goals", icon: GraduationCap, label: () => "Postgraduate education", render: ({ t, rows }) => <EducationSlide t={t} rows={rows.pg} p="pg" /> },
  32: { group: "Goals", icon: HeartStraight, label: () => "Children's marriage", render: ({ t }) => <GoalSlide t={{ ...t, marriage_cost_label: "Combined cost today" }} p="marriage_" /> },
  33: { group: "Assets", icon: HandCoins, label: () => "Sukanya Samriddhi", render: ({ t }) => (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        <KV title="Investment summary" items={[["Start date", t.ssy_start_date], ["Annual contribution", t.ssy_annual_contribution], ["Interest rate", t.ssy_rate], ["Interest earned", t.ssy_interest_to_date], ["Current value", t.ssy_current_value]]} />
        <KV title="At maturity" items={[["End date", t.ssy_end_date], ["Contributions end", t.ssy_contributions_end], ["Interest rate", t.ssy_rate], ["Interest earned", t.ssy_interest_at_maturity], ["Value at maturity", t.ssy_maturity_value]]} />
      </div>
      <Comment>{t.ssy_comment}</Comment>
    </>
  ) },
  15: { group: "Policies", icon: Umbrella, label: () => "Protection plan", render: ({ t }) => (
    <>
      <Lead>{t.protection_intro}</Lead>
      <Stats cols={3} items={[
        { label: "Cover recommended", value: t.cover_recommended, tone: "accent" },
        { label: "Life cover on the earning member", value: t.life_cover_current },
        { label: "Paid in premiums every year", value: t.annual_premium_total },
      ]} />
    </>
  ) },
  16: { group: "Policies", icon: Scroll, label: (s) => `Insurance policies${s.cont ? " (cont.)" : ""}`, render: ({ t, rows }) => (
    <>
      <Table rows={rows.policy} cols={[{ key: "name", label: "Policy" }, { key: "start", label: "Start" }, { key: "premium", label: "Premium", num: true }, { key: "maturity", label: "Maturity" }, { key: "payout", label: "Annual payout", num: true }, { key: "remarks", label: "Remarks" }]} />
      <Comment>{t.policies_comment}</Comment>
    </>
  ) },
  17: { group: "Policies", icon: ShieldCheck, label: () => "How cover is classified", render: ({ t }) => (
    <>
      <div className="grid gap-4 md:grid-cols-3">
        <KV title="Life insurance" items={[["Term", COVER_STATUS(t.cover_term_status)], ["ULIP", COVER_STATUS(t.cover_ulip_status)], ["Endowment", COVER_STATUS(t.cover_endowment_status)]]} />
        <KV title="Medical insurance" items={[["Family floater", COVER_STATUS(t.cover_floater_status)], ["Super top-up", COVER_STATUS(t.cover_topup_status)]]} />
        <KV title="Critical illness & riders" items={[["Personal accident", COVER_STATUS(t.cover_pa_status)], ["Critical illness", COVER_STATUS(t.cover_ci_status)], ["Waiver of premium", COVER_STATUS(t.cover_waiver_status)]]} />
      </div>
      <Comment>{t.cover_classification_comment}</Comment>
    </>
  ) },
  18: { group: "Policies", icon: ShieldCheck, label: () => "The cover gap", render: ({ t }) => (
    <>
      <Headline>{t.cover_gap_headline}</Headline>
      <Stats cols={3} items={[
        { label: "Short of the recommended cover", value: t.cover_gap, note: t.cover_gap_note, tone: "bad" },
        { label: "Debt the payout clears first", value: t.total_liabilities, note: t.cover_debt_note },
        { label: "Year cover must reach", value: t.retirement_year, note: "When earned income stops by design" },
      ]} />
      <Comment>{t.cover_gap_comment}</Comment>
    </>
  ) },
  19: { group: "Policies", icon: ShieldCheck, label: () => "What we are suggesting", render: ({ t, rows }) => (
    <>
      <Headline>{t.cover_suggestion_headline}</Headline>
      <div className="grid gap-4 md:grid-cols-2">
        {([["Today", "cover_today", t.cover_today_summary, t.cover_today_total], ["Recommended", "cover_rec", t.cover_rec_summary, t.cover_rec_total]] as const).map(([title, k, summary, total]) => (
          <Panel key={k}>
            <Caption>{title}</Caption>
            {summary ? <p className="mt-1 text-sm text-body">{summary}</p> : null}
            <ul className="mt-2 divide-y divide-border">
              {(rows[k] ?? []).map((r, i) => (
                <li key={i} className="flex justify-between gap-3 py-2 text-sm">
                  <span className="text-body">{r.label}</span>
                  <span className="figure text-right"><span className="font-medium text-heading">{r.cover}</span> <span className="text-muted-foreground">· {r.premium}</span></span>
                </li>
              ))}
            </ul>
            <p className="mt-2 flex justify-between border-t border-border pt-2 text-sm font-semibold text-heading"><span>Total premium</span><span className="figure">{total || DASH}</span></p>
          </Panel>
        ))}
      </div>
      <Comment>{t.cover_suggestion_comment}</Comment>
    </>
  ) },
  34: { group: "Goals", icon: PiggyBank, label: ({ t }) => `Retirement at ${t.retirement_age ?? ""}`.trim(), render: ({ t }) => (
    <>
      <Lead>{t.retirement_section_intro}</Lead>
      <Stats cols={2} items={[{ label: "Corpus required", value: t.corpus_required }, { label: "Corpus projected", value: t.corpus_projected, tone: rupees(t.corpus_projected) >= rupees(t.corpus_required) ? "good" : "bad" }]} />
    </>
  ) },
  35: { group: "Assets", icon: Bank, label: () => "Provident Fund", render: ({ t }) => (
    <RetirementAsset t={t} p="pf" bars stats={[{ label: "Current balance", value: t.pf_current_value }, { label: "Monthly contribution", value: t.pf_contribution }, { label: "Step-up assumed", value: t.pf_step_up }, { label: "Interest rate", value: t.pf_roi }]} />
  ) },
  36: { group: "Assets", icon: Bank, label: () => "Public Provident Fund", render: ({ t }) => (
    <RetirementAsset t={t} p="ppf" bars stats={[{ label: "Combined balance", value: t.ppf_current_value }, { label: "Annual contribution", value: t.ppf_contribution }, { label: "Interest rate", value: t.ppf_roi }, { label: "Accounts held", value: t.ppf_accounts }]} />
  ) },
  37: { group: "Assets", icon: ChartLineUp, label: () => "Direct equity", render: ({ t }) => (
    <>
      <RetirementAsset t={t} p="equity" stats={[{ label: "Current value", value: t.equity_current_value }, { label: "Holdings", value: t.equity_holdings_count ? `${t.equity_holdings_count} stocks` : undefined }, { label: "Top four weight", value: t.equity_top_weight }, { label: "Assumed return", value: t.equity_roi }]} />
      <div className="mt-4">
        <Stats cols={3} items={[
          { label: t.equity_earmarked_label ? `${t.equity_earmarked_label}${t.equity_earmarked_year ? ` · ${t.equity_earmarked_year}` : ""}` : "Earmarked", value: t.equity_earmarked_value },
          { label: "Retained for retirement", value: t.equity_retained_value, note: t.equity_retained_note },
          { label: "Growth to retirement", value: t.equity_growth_value },
        ]} />
      </div>
    </>
  ) },
  38: { group: "Assets", icon: Bank, label: () => "National Pension Scheme", render: ({ t }) => (
    <>
      <RetirementAsset t={t} p="nps" stats={[{ label: "Current value", value: t.nps_current_value }, { label: "Monthly contribution", value: t.nps_contribution }, { label: "Allocation", value: t.nps_equity_allocation }, { label: "Assumed return", value: t.nps_roi }]} />
      <div className="mt-4">
        <Stats items={[
          { label: `At maturity in ${t.nps_maturity_year ?? ""}`.trim(), value: t.nps_maturity_value, note: t.nps_gap_label },
          { label: "Lump sum (60%)", value: t.nps_lumpsum },
          { label: "Annuity (40%)", value: t.nps_annuity },
        ]} />
      </div>
    </>
  ) },
  39: { group: "Cashflow", icon: TrendUp, label: () => "The cash-flow ladder", render: ({ t }) => (
    <><Headline>{t.ladder_headline}</Headline><Comment label="Commentary">{t.ladder_comment}</Comment></>
  ) },
  40: { group: "Goals", icon: Stack, label: ({ t }) => `Retirement corpus${t.retirement_year ? ` · ${t.retirement_year}` : ""}`, render: ({ t, rows }) => (
    <>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel>
          <Caption>Available at retirement</Caption>
          <div className="mt-3"><Bars rows={rows.corpus_now} /></div>
          {rows.corpus_later?.length ? (
            <>
              <Caption className="mt-5">Available later, or on a decision</Caption>
              <div className="mt-3"><Bars rows={rows.corpus_later} tone="navy" /></div>
            </>
          ) : null}
        </Panel>
        <div className="grid content-start gap-3">
          <Stats cols={2} items={[{ label: `Available in ${t.retirement_year ?? ""}`.trim(), value: t.corpus_liquid_total, note: t.retirement_age ? `Liquid and drawable at age ${t.retirement_age}` : undefined, tone: "good" }]} />
        </div>
      </div>
    </>
  ) },
  41: { group: "Goals", icon: Target, label: () => "Retirement outlook", render: ({ t }) => (
    <>
      <Stats items={[
        { label: "Retirement year", value: t.retirement_year },
        { label: "Years left", value: t.years_to_retirement ? `${t.years_to_retirement} years` : undefined },
        { label: "Monthly expense", value: t.retirement_monthly_expense },
        { label: "Other income", value: t.rental_income },
        { label: "Annuity required", value: t.annuity_required },
        { label: "Inflation rate", value: t.inflation_rate ? `~${t.inflation_rate}` : undefined },
        { label: "Corpus required", value: t.corpus_required },
        { label: "Available corpus", value: t.corpus_projected, tone: rupees(t.corpus_projected) >= rupees(t.corpus_required) ? "good" : "bad" },
      ]} />
      <Panel className="mt-4">
        <Caption>Retirement summary</Caption>
        {t.retirement_summary_1 ? <p className="mt-1.5 text-sm leading-relaxed text-body">{t.retirement_summary_1}</p> : null}
        {t.retirement_summary_2 ? <p className="mt-2 text-sm leading-relaxed text-body">{t.retirement_summary_2}</p> : null}
      </Panel>
    </>
  ) },
  42: { group: "Goals", icon: Wallet, label: () => "Corpus & annuity", render: ({ t, rows }) => (
    <>
      <Panel>
        <Caption>Corpus break-up used for retirement</Caption>
        <div className="mt-3"><Bars rows={rows.corpus_breakup} /></div>
      </Panel>
      <Comment label="Commentary">{t.annuity_comment}</Comment>
    </>
  ) },
  43: { group: "Policies", icon: Scroll, label: () => "Legacy & estate planning", render: ({ t }) => (
    <>
      <Steps items={[{ title: "Will", desc: t.legacy_will_note }, { title: "Nominations", desc: t.legacy_nominations_note }, { title: "NPS at 60", desc: t.legacy_nps_note }, { title: "Records", desc: t.legacy_records_note }]} />
      <Comment label="Commentary">{t.legacy_comment}</Comment>
    </>
  ) },
  44: { group: "Client snapshot", icon: ListChecks, label: (s) => `Action plan${s.cont ? " (cont.)" : ""}`, render: ({ rows }) => (
    <Steps items={(rows.action ?? []).map((r) => ({ title: r.title, desc: r.desc }))} />
  ) },
  45: { group: "Client snapshot", icon: CheckSquare, label: () => "What we are suggesting", render: ({ t, rows }) => (
    <>
      <Steps items={(rows.suggestion ?? []).map((r) => ({ title: r.title, desc: r.desc, extra: r.outcome }))} />
      <Comment label="Commentary">{t.suggestions_comment}</Comment>
    </>
  ) },
  46: { group: "Client snapshot", icon: TrendUp, label: () => "Client outcomes", render: ({ t }) => (
    <>
      <Headline>{t.outcomes_headline}</Headline>
      <div className="grid gap-4 md:grid-cols-3">
        {([["Loan burden", t.outcome_loan_note], ["Protection", t.outcome_protection_note], ["Goal alignment", t.outcome_goals_note]] as const).map(([title, note]) =>
          note ? (
            <Panel key={title}>
              <Caption>{title}</Caption>
              <p className="mt-1.5 text-sm leading-relaxed text-body">{note}</p>
            </Panel>
          ) : null,
        )}
      </div>
      <Comment label="Commentary">{t.outcomes_comment}</Comment>
    </>
  ) },
  47: { group: "Client snapshot", icon: ListChecks, label: () => "Key takeaways", render: ({ t, rows }) => (
    <>
      <Steps items={(rows.takeaway ?? []).map((r) => ({ title: r.title, desc: r.desc }))} />
      {t.next_step ? <Comment label="Next step">{t.next_step}</Comment> : null}
    </>
  ) },
  48: { group: "Client snapshot", icon: Info, label: () => "Assumptions & disclaimer", render: ({ t }) => (
    <>
      <Stats items={[
        { label: "Inflation", value: t.inflation_rate },
        { label: "Education inflation", value: t.assumption_education_inflation },
        { label: "Equity return", value: t.assumption_equity_return },
        { label: "Debt return", value: t.assumption_debt_return },
        { label: "Post-retirement return", value: t.assumption_post_retirement_return },
        { label: "Life expectancy", value: t.life_expectancy ? `${t.life_expectancy} years` : undefined },
      ]} />
      <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
        This plan is based on current market conditions and assumed rates of return that may not reflect future
        performance. Returns are illustrative and not guaranteed; past performance does not indicate future results.
        Investments in mutual funds and other financial products are subject to market risks.
      </p>
    </>
  ) },
  49: { group: "Client snapshot", icon: Handshake, label: () => "Contact", render: ({ t }) => (
    <KV items={[["Advisor", t.advisor_name], ["Designation", t.advisor_designation], ["Email", t.advisor_email && t.advisor_email !== DASH ? t.advisor_email : undefined], ["Website", "www.armstrong-cap.com"], ["Review", t.review_date_caps]]} />
  ) },
};

function LoanSlide({ t, k }: { t: Record<string, string>; k: "1" | "2" }) {
  const l = (f: string) => t[`loan_${k}_${f}`];
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        <KV title="Loan details" items={[["Amount outstanding", l("outstanding")], ["Interest rate", l("rate")], ["EMI", l("emi")], ["Closing year", l("closing_year")], ["Interest on outstanding", l("interest_outstanding")]]} />
        <KV title="Prepayment" items={[["Prepayment amount", l("prepay_amount")], ["EMI top-up", l("emi_topup")], ["Interest saved", l("interest_saved")], ["New closing year", l("new_closing_year")], ["Years saved", l("years_saved")]]} />
      </div>
      <Comment label="Commentary">{l("comment")}</Comment>
    </>
  );
}

/** Slides 1–5 are drawn by PlanDeckSections; these are the ones it does not cover. */
const OWN_SECTIONS = new Set([1, 2, 3, 4, 5]);
/** The plan review's groups, in order. */
export const PLAN_GROUPS = ["Client snapshot", "Assets", "Liabilities", "Goals", "Policies", "Cashflow"] as const;

/** Every other page of the deck, as navigator sections grouped by theme. */
export function DeckSlideSections({ slides, skip }: { slides: DeckSlide[]; skip?: ReadonlySet<number> }) {
  const items = slides
    // Client snapshot is only the personal / spouse / kids cards (PlanDeckSections).
    .filter((s) => !OWN_SECTIONS.has(s.n) && !skip?.has(s.n) && SPECS[s.n]?.group !== "Client snapshot")
    .map((s, i) => ({ s, i, spec: SPECS[s.n] }));
  return (
    <>
      {items.map(({ s, i, spec }) => {
        const label = spec ? spec.label(s) : `Slide ${s.n}`;
        const icon = spec?.icon ?? Info;
        return (
          <NavSection key={`${s.n}-${i}`} id={`slide-${s.n}-${i}`} label={label} icon={icon} group={spec?.group ?? "Client snapshot"} order={s.n * 10 + i / 100}>
            <SectionTitle icon={icon} tone={spec?.tone ?? "blue"}>{label}</SectionTitle>
            {spec ? spec.render(s) : <Fallback t={s.t} />}
          </NavSection>
        );
      })}
    </>
  );
}

/** One deck page drawn inside another section, under a smaller heading. */
export function DeckSlideBody({ slide, title, bare }: { slide: DeckSlide; title?: string; bare?: boolean }) {
  const spec = SPECS[slide.n];
  const Icon = spec?.icon ?? Info;
  if (bare) return <>{spec ? spec.render(slide) : <Fallback t={slide.t} />}</>;
  return (
    <div className="mt-7">
      <h4 className="mb-3 flex items-center gap-2 text-sm font-semibold text-heading">
        <Icon size={18} weight="duotone" className="text-blue-600 dark:text-blue-300" />
        {title ?? (spec ? spec.label(slide) : `Slide ${slide.n}`)}
      </h4>
      {spec ? spec.render(slide) : <Fallback t={slide.t} />}
    </div>
  );
}
