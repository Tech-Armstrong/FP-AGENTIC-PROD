"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import {
  Bank,
  CalendarCheck,
  CaretRight,
  CheckCircle,
  Coins,
  HandCoins,
  Lightbulb,
  Scales,
  Timer,
  TrendDown,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { SectionTitle } from "./ui/SectionHeading";
import { NavSection, useGoToSection } from "./ui/SectionNavigator";
import { DeckSlideBody, type DeckSlide } from "./DeckSlides";

/** One loan as POST /financial-plan/deck-preview returns it (`liabilities.loans`). */
export type LoanDetail = {
  key: string;
  name: string;
  outstanding: string;
  outstanding_amount: number;
  emi: string;
  rate?: string | null;
  closes?: string | null;
  new_closes?: string | null;
  months_left?: number | null;
  months_saved: number;
  interest_remaining?: string | null;
  interest_saved?: string | null;
  prepay_total?: string | null;
  revised_emi?: string | null;
  prepaying: boolean;
  strategy: string;
  treatment?: string | null;
  reason?: string | null;
  comment?: string | null;
  schedule: { when: string; amount: string }[];
  priority_score?: number | null;
  priority_note?: string | null;
  loan_rate?: string | null;
  investment_return?: string | null;
  penalty_months: number;
  freed: { year: string; amount: string }[];
  path: { year: number; base: number; plan: number }[];
};

export type LiabilitiesPreview = {
  total_outstanding: string;
  total_emi: string;
  emi_ratio?: string | null;
  emi_status?: string | null;
  debt_free_year?: string | null;
  liquidity: { label: string; value: string }[];
  loans: LoanDetail[];
};

/** Deck pages about the first loan's prepayment, drawn inside that loan's section. */
const FIRST_LOAN_SLIDES = [21, 22, 23, 24, 25];
/** Deck pages the liabilities sections replace or carry. */
export const LIABILITY_SLIDES = new Set([8, 9, ...FIRST_LOAN_SLIDES]);

/** Categorical slots (dataviz default palette, light / dark), by loan position. */
const SLOTS: [string, string][] = [
  ["#257de0", "#338ced"],
  ["#f47230", "#e76624"],
  ["#00b894", "#00a888"],
  ["#f2a600", "#d28e05"],
  ["#ee7fac", "#e24d8b"],
  ["#008a17", "#0aac23"],
  ["#6a4ce2", "#9887ef"],
  ["#ec4647", "#eb6263"],
];
const swatch = (i: number) => {
  const [light, dark] = SLOTS[i % SLOTS.length];
  return { "--c": light, "--cd": dark } as CSSProperties;
};

const DASH = "—";
const lakh = (n: number) =>
  n >= 1e7 ? `₹${(n / 1e7).toFixed(2)} Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(1)} L` : `₹${Math.round(n).toLocaleString("en-IN")}`;

function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("rounded-xl border border-border bg-surface p-5", className)}>{children}</div>;
}

function Caption({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground", className)}>{children}</p>;
}

function Tile({ icon: Icon, label, value, sub, tone }: {
  icon: typeof Bank;
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "good" | "bad";
}) {
  return (
    <div className="rounded-lg bg-canvas px-4 py-3">
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Icon size={14} weight="duotone" aria-hidden />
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

const STATUS_STYLE: Record<string, string> = {
  normal: "bg-green-50 text-green-800 ring-green-100 dark:bg-green-950/50 dark:text-green-300 dark:ring-green-900",
  elevated: "bg-amber-50 text-amber-800 ring-amber-100 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-900",
  high: "bg-red-50 text-red-700 ring-red-100 dark:bg-red-950/50 dark:text-red-300 dark:ring-red-900",
};

/* ── Summary ────────────────────────────────────────────────── */
function LiabilitySummary({ l }: { l: LiabilitiesPreview }) {
  const goTo = useGoToSection();
  const [hover, setHover] = useState<number | null>(null);
  const total = l.loans.reduce((a, x) => a + x.outstanding_amount, 0) || 1;
  const freed = l.loans
    .flatMap((x, i) => x.freed.map((f) => ({ ...f, name: x.name, i })))
    .sort((a, b) => a.year.localeCompare(b.year));
  const status = (l.emi_status ?? "").toLowerCase();

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Tile icon={Scales} label="Total outstanding" value={l.total_outstanding} sub={`${l.loans.length} loan${l.loans.length === 1 ? "" : "s"}`} />
        <Tile
          icon={Coins}
          label="EMIs every month"
          value={l.total_emi}
          sub={
            l.emi_ratio ? (
              <span className="inline-flex items-center gap-1.5">
                {l.emi_ratio} of income
                {status ? (
                  <span className={cn("rounded-full px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide ring-1 ring-inset", STATUS_STYLE[status] ?? STATUS_STYLE.elevated)}>
                    {status}
                  </span>
                ) : null}
              </span>
            ) : null
          }
        />
        <Tile icon={CalendarCheck} label="Debt-free by" value={l.debt_free_year ?? DASH} sub="On the plan below" tone="good" />
      </div>

      <Panel>
        <Caption>Outstanding by loan</Caption>
        <div className="mt-4 flex h-3.5 gap-[2px] overflow-hidden rounded-full" role="img" aria-label="Outstanding balance by loan">
          {l.loans.map((x, i) => (
            <span
              key={x.key}
              style={{ ...swatch(i), width: `${Math.max(1.5, (x.outstanding_amount / total) * 100)}%` }}
              className={cn(
                "h-full bg-[var(--c)] transition-opacity duration-200 first:rounded-l-full last:rounded-r-full dark:bg-[var(--cd)]",
                hover != null && hover !== i && "opacity-40",
              )}
              title={`${x.name}: ${x.outstanding}`}
            />
          ))}
        </div>
        <ul className="mt-3 divide-y divide-border">
          {l.loans.map((x, i) => (
            <li key={x.key}>
              <button
                type="button"
                onClick={() => goTo(x.key)}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                className="group grid w-full grid-cols-[0.75rem_minmax(0,1fr)_auto_auto_1rem] items-center gap-3 rounded-md px-2 py-2.5 text-left text-sm transition-colors hover:bg-canvas"
              >
                <span style={swatch(i)} className="h-3 w-3 rounded-full bg-[var(--c)] dark:bg-[var(--cd)]" aria-hidden />
                <span className="min-w-0">
                  <span className="block truncate font-medium text-heading">{x.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {x.rate} · {x.emi} / month · closes {x.new_closes ?? x.closes}
                  </span>
                </span>
                <span
                  className={cn(
                    "hidden rounded-full px-2 py-0.5 text-[11px] font-semibold sm:inline",
                    x.prepaying
                      ? "bg-green-50 text-green-800 dark:bg-green-950/50 dark:text-green-300"
                      : "bg-canvas text-muted-foreground ring-1 ring-inset ring-border",
                  )}
                >
                  {x.prepaying ? "Prepay" : "Keep EMI"}
                </span>
                <span className="figure text-right font-semibold text-heading">{x.outstanding}</span>
                <CaretRight size={14} className="text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        {freed.length ? (
          <Panel>
            <Caption>When EMIs free up</Caption>
            <ol className="relative mt-4 space-y-3.5 before:absolute before:bottom-1 before:left-[5px] before:top-1 before:w-px before:bg-border">
              {freed.map((f) => (
                <li key={`${f.year}-${f.name}`} className="relative flex items-center gap-3 pl-5 text-sm">
                  <span style={swatch(f.i)} className="absolute left-0 h-[11px] w-[11px] rounded-full bg-[var(--c)] ring-2 ring-surface dark:bg-[var(--cd)]" aria-hidden />
                  <span className="figure w-11 shrink-0 font-semibold text-heading">{f.year}</span>
                  <span className="min-w-0 flex-1 truncate text-body">{f.name} closes</span>
                  <span className="figure shrink-0 font-medium text-green-700 dark:text-green-300">+{f.amount} / month</span>
                </li>
              ))}
            </ol>
          </Panel>
        ) : null}
        {l.liquidity.length ? (
          <Panel>
            <Caption>Room to prepay today</Caption>
            <dl className="mt-2 divide-y divide-border">
              {l.liquidity.map((r, i) => (
                <div key={r.label} className="flex items-center justify-between gap-4 py-2 text-sm">
                  <dt className="text-muted-foreground">{r.label}</dt>
                  <dd className={cn("figure font-medium text-heading", i === l.liquidity.length - 1 && "font-semibold text-green-700 dark:text-green-300")}>
                    {r.value}
                  </dd>
                </div>
              ))}
            </dl>
          </Panel>
        ) : null}
      </div>
    </div>
  );
}

/* ── Balance over time ─────────────────────────────────────── */
function BalanceChart({ loan, slot }: { loan: LoanDetail; slot: number }) {
  const pts = loan.path;
  const [hover, setHover] = useState<number | null>(null);
  if (pts.length < 2) return null;
  const W = 600;
  const H = 170;
  const pad = 6;
  const max = Math.max(1, ...pts.map((p) => Math.max(p.base, p.plan)));
  const x = (i: number) => pad + (i / (pts.length - 1)) * (W - pad * 2);
  const y = (v: number) => pad + (1 - v / max) * (H - pad * 2);
  const line = (k: "base" | "plan") => pts.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p[k])}`).join(" ");
  const area = `${line("plan")} L${x(pts.length - 1)},${H - pad} L${x(0)},${H - pad} Z`;
  const differs = loan.prepaying && pts.some((p) => Math.abs(p.base - p.plan) > 1);
  const h = hover != null ? pts[hover] : null;
  const step = Math.ceil(pts.length / 8);

  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Caption>Balance over time</Caption>
        <div className="flex items-center gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span style={swatch(slot)} className="h-[3px] w-4 rounded-full bg-[var(--c)] dark:bg-[var(--cd)]" aria-hidden />
            {differs ? "With prepayment" : "On the current EMI"}
          </span>
          {differs ? (
            <span className="flex items-center gap-1.5">
              <span className="h-0 w-4 border-t-2 border-dashed border-ink-300 dark:border-ink-500" aria-hidden />
              EMI only
            </span>
          ) : null}
        </div>
      </div>
      <div className="relative mt-4" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-44 w-full overflow-visible" role="img" aria-label={`${loan.name} balance by year`}>
          {[0.5, 1].map((f) => (
            <line key={f} x1={pad} x2={W - pad} y1={y(max * f)} y2={y(max * f)} className="stroke-border" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ))}
          <line x1={pad} x2={W - pad} y1={H - pad} y2={H - pad} className="stroke-border" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          <path d={area} style={swatch(slot)} className="fill-[var(--c)] opacity-[0.12] dark:fill-[var(--cd)] dark:opacity-20" />
          {differs ? (
            <path d={line("base")} fill="none" strokeWidth={2} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" className="stroke-ink-300 dark:stroke-ink-500" />
          ) : null}
          <path d={line("plan")} fill="none" strokeWidth={2} vectorEffect="non-scaling-stroke" style={swatch(slot)} className="stroke-[var(--c)] dark:stroke-[var(--cd)]" />
          {hover != null ? (
            <line x1={x(hover)} x2={x(hover)} y1={pad} y2={H - pad} className="stroke-ink-300 dark:stroke-ink-500" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ) : null}
        </svg>
        {/* hover targets: one column per year */}
        <div className="absolute inset-0 flex">
          {pts.map((p, i) => (
            <div key={p.year} className="h-full flex-1" onMouseEnter={() => setHover(i)} />
          ))}
        </div>
        {hover != null ? (
          <span
            style={{ ...swatch(slot), left: `${(x(hover) / W) * 100}%`, top: `${(y(pts[hover].plan) / H) * 100}%` }}
            className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--c)] ring-2 ring-surface dark:bg-[var(--cd)]"
            aria-hidden
          />
        ) : null}
        {h ? (
          <div
            className="chart-tip-enter pointer-events-none absolute top-0 z-10 min-w-[9rem] rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-elevation-sm"
            style={{
              left: `${(x(hover!) / W) * 100}%`,
              transform: `translateX(${hover! > pts.length / 2 ? "calc(-100% - 12px)" : "12px"})`,
            }}
          >
            <p className="font-semibold text-heading">End of {h.year}</p>
            <p className="figure mt-1 flex justify-between gap-3 text-body">
              <span>{differs ? "With prepayment" : "Balance"}</span>
              <span className="font-semibold text-heading">{lakh(h.plan)}</span>
            </p>
            {differs ? (
              <p className="figure flex justify-between gap-3 text-muted-foreground">
                <span>EMI only</span>
                <span>{lakh(h.base)}</span>
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="figure mt-2 flex justify-between text-[11px] text-muted-foreground">
        {pts.map((p, i) => (
          <span key={p.year} className={cn(i % step && i !== pts.length - 1 && "invisible")}>
            {p.year}
          </span>
        ))}
      </div>
    </Panel>
  );
}

/* ── One loan ───────────────────────────────────────────────── */
function LoanView({ loan, slot }: { loan: LoanDetail; slot: number }) {
  const rate = parseFloat(String(loan.loan_rate ?? loan.rate ?? "").replace("%", "")) || 0;
  const ret = parseFloat(String(loan.investment_return ?? "").replace("%", "")) || 0;
  const scale = Math.max(rate, ret, 1);

  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <span style={swatch(slot)} className="h-2.5 w-2.5 rounded-full bg-[var(--c)] dark:bg-[var(--cd)]" aria-hidden />
              Outstanding today
            </p>
            <p className="figure mt-1.5 text-2xl font-semibold text-heading">{loan.outstanding}</p>
          </div>
          <span className="figure rounded-full bg-canvas px-2.5 py-1 text-xs font-semibold text-heading ring-1 ring-inset ring-border">
            {loan.rate} interest
          </span>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile icon={Coins} label="EMI" value={loan.emi} sub="every month" />
          <Tile icon={CalendarCheck} label="Closes" value={loan.closes ?? DASH} sub={loan.months_left ? `${loan.months_left} EMIs left` : null} />
          <Tile icon={TrendDown} label="Interest still to pay" value={loan.interest_remaining ?? DASH} sub="on the current EMI" />
          <Tile
            icon={Timer}
            label="Prepayment lock-in"
            value={loan.penalty_months ? `${loan.penalty_months} months` : "None"}
            sub={loan.penalty_months ? "before prepaying without a penalty" : "free to prepay"}
          />
        </div>
      </Panel>

      <div
        className={cn(
          "rounded-xl border p-5",
          loan.prepaying
            ? "border-green-100 bg-green-50/70 dark:border-green-900 dark:bg-green-950/30"
            : "border-blue-100 bg-blue-50/60 dark:border-blue-900 dark:bg-blue-950/30",
        )}
      >
        <div className="flex items-start gap-3">
          <span
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
              loan.prepaying ? "bg-green-600 text-white" : "bg-blue-600 text-white",
            )}
          >
            {loan.prepaying ? <HandCoins size={19} weight="duotone" /> : <CheckCircle size={19} weight="duotone" />}
          </span>
          <div className="min-w-0 flex-1">
            <Caption>Our recommendation</Caption>
            <p className="mt-0.5 font-display text-lg font-semibold text-heading">
              {loan.strategy}
              {loan.treatment ? <span className="font-normal text-muted-foreground"> · {loan.treatment}</span> : null}
            </p>
            {loan.reason ? <p className="mt-1 text-sm text-body">Because {loan.reason}.</p> : null}
          </div>
        </div>

        {loan.prepaying ? (
          <>
            <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Tile icon={HandCoins} label="Prepaid in total" value={loan.prepay_total ?? DASH} />
              <Tile icon={TrendDown} label="Interest saved" value={loan.interest_saved ?? DASH} tone="good" />
              <Tile
                icon={CalendarCheck}
                label="Now closes"
                value={loan.new_closes ?? DASH}
                sub={loan.months_saved ? `${loan.months_saved} months sooner` : null}
                tone="good"
              />
              <Tile icon={Coins} label="EMI after prepaying" value={loan.revised_emi ?? loan.emi} />
            </div>
            {loan.schedule.length ? (
              <div className="mt-4">
                <Caption className="text-[10px]">Prepayment schedule</Caption>
                <ol className="mt-2 flex flex-wrap gap-2">
                  {loan.schedule.map((p, i) => (
                    <li key={`${p.when}-${i}`} className="figure rounded-md bg-surface px-2.5 py-1.5 text-xs ring-1 ring-inset ring-border">
                      <span className="text-muted-foreground">{p.when}</span>
                      <span className="ml-1.5 font-semibold text-heading">{p.amount}</span>
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
          </>
        ) : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <BalanceChart loan={loan} slot={slot} />
        {loan.investment_return ? (
          <Panel>
            <Caption>Loan cost vs. investment return</Caption>
            <div className="mt-4 space-y-3.5">
              {[
                { label: "This loan costs", value: loan.loan_rate ?? loan.rate ?? DASH, n: rate, cls: "bg-red-500 dark:bg-red-400" },
                { label: "Investments are expected to earn", value: loan.investment_return, n: ret, cls: "bg-green-600 dark:bg-green-400" },
              ].map((r) => (
                <div key={r.label}>
                  <div className="flex justify-between text-sm">
                    <span className="text-body">{r.label}</span>
                    <span className="figure font-semibold text-heading">{r.value}</span>
                  </div>
                  <div className="mt-1.5 h-2 rounded-full bg-muted">
                    <div className={cn("h-full rounded-full", r.cls)} style={{ width: `${(r.n / scale) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-4 flex gap-2 text-xs leading-relaxed text-muted-foreground">
              <Lightbulb size={15} weight="duotone" className="mt-px shrink-0" aria-hidden />
              {rate <= ret
                ? "Investments earn more than the loan costs, so surplus money works harder invested."
                : loan.prepaying
                  ? "The loan costs more than investments earn, so paying it down early saves money."
                  : "The loan costs more than investments earn, but prepaying it would gain too little here."}
            </p>
            {loan.priority_score != null ? (
              <p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground">
                Prepayment priority <span className="figure font-semibold text-heading">{loan.priority_score}/100</span>
              </p>
            ) : null}
          </Panel>
        ) : null}
      </div>

      {loan.comment ? (
        <div className="rounded-lg bg-canvas px-4 py-3">
          <Caption className="text-[10px]">Advisor comment</Caption>
          <p className="mt-1 text-sm leading-relaxed text-body">{loan.comment}</p>
        </div>
      ) : null}
    </div>
  );
}

/** Liabilities group: a summary, then one section per loan. */
export function LiabilitySections({ l, slides }: { l: LiabilitiesPreview; slides: DeckSlide[] }) {
  return (
    <>
      <NavSection id="liability-summary" label="Summary" icon={Scales} group="Liabilities" order={70}>
        <SectionTitle icon={Scales} tone="blue">Liabilities summary</SectionTitle>
        <LiabilitySummary l={l} />
      </NavSection>
      {l.loans.map((loan, i) => (
        <NavSection key={loan.key} id={loan.key} label={loan.name} icon={Bank} group="Liabilities" order={71 + i}>
          <SectionTitle icon={Bank} tone="blue">{loan.name}</SectionTitle>
          <LoanView loan={loan} slot={i} />
          {i === 0
            ? slides.filter((s) => FIRST_LOAN_SLIDES.includes(s.n)).map((s, k) => <DeckSlideBody key={`${s.n}-${k}`} slide={s} />)
            : null}
        </NavSection>
      ))}
    </>
  );
}

/** Liabilities group when the client has no loans, so the group is still there to open. */
export function NoLiabilitiesSection() {
  return (
    <NavSection id="liability-summary" label="Summary" icon={Scales} group="Liabilities" order={70}>
      <SectionTitle icon={Scales} tone="blue">Liabilities summary</SectionTitle>
      <div className="flex items-start gap-3 rounded-xl border border-green-100 bg-green-50/70 p-5 dark:border-green-900 dark:bg-green-950/30">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-green-600 text-white">
          <CheckCircle size={19} weight="duotone" />
        </span>
        <div>
          <p className="font-display text-lg font-semibold text-heading">No loans on record</p>
          <p className="mt-1 text-sm text-body">
            There are no EMIs to plan around, so every rupee of surplus can go to the goals. Add any loan in the client
            details and make a new plan to see its prepayment advice here.
          </p>
        </div>
      </div>
    </NavSection>
  );
}
