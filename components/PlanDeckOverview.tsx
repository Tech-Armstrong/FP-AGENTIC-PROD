"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import {
  Baby,
  Bank,
  Briefcase,
  Buildings,
  CaretRight,
  Certificate,
  ChartPieSlice,
  Drop,
  HandCoins,
  Cake,
  CalendarBlank,
  Gauge,
  GraduationCap,
  Heart,
  HourglassMedium,
  IdentificationCard,
  PiggyBank,
  Scales,
  Wallet,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { SectionTitle } from "./ui/SectionHeading";
import { NavSection, useGoToSection } from "./ui/SectionNavigator";
import { DeckSlideBody, DeckSlideSections, type DeckSlide } from "./DeckSlides";
import { LIABILITY_SLIDES, LiabilitySections, NoLiabilitiesSection, type LiabilitiesPreview } from "./PlanLiabilities";
import { GOAL_SLIDES, GoalSections, type GoalDetail } from "./PlanGoals";
import { POLICY_SLIDES, PolicySections, type PoliciesPreview } from "./PlanPolicies";
import { CASHFLOW_SLIDES, CashflowSections, type JourneyPreview } from "./PlanCashflow";

type AssetCategory = {
  key: "liquid" | "fixed" | "ssy" | "rsu" | "esops" | "retirement";
  label: string;
  amount: number;
  value: string;
  share: string;
  items: { label: string; value: string; detail?: string | null }[];
};
type KidStage = { stream: string; destination?: string | null; target?: string | null };
type KidDetail = {
  name: string;
  dob?: string | null;
  age?: number | string | null;
  gender?: string | null;
  ug?: KidStage | null;
  pg?: KidStage | null;
  savings: { label: string; value?: string | null }[];
};

/** The deck's first five slides, as returned by POST /api/financial-plan/deck-preview. */
export type DeckPreview = {
  cover: { client_display_name?: string | null; review_date?: string | null };
  personal: {
    client_name?: string | null;
    client_dob?: string | null;
    client_age?: string | null;
    retirement_age?: string | null;
    retirement_year?: string | null;
    spouse_name?: string | null;
    spouse_dob?: string | null;
    children?: { name: string; age?: number | string | null }[];
    years_to_retirement?: string | null;
    risk_appetite?: string | null;
    goals?: { name: string; years: string }[];
    goals_by_priority?: { rank: number; name: string; year?: string | null; corpus?: string | null }[];
    goal_order_source?: string | null;
    organization?: string | null;
    desired_annuity?: string | null;
    spouse?: {
      name?: string | null;
      dob?: string | null;
      age?: number | null;
      holdings: { label: string; value?: string | null }[];
      pf_monthly?: string | null;
    } | null;
    children_detail?: KidDetail[];
  };
  cashflow: {
    gross_monthly_income?: string | null;
    monthly_expenses?: string | null;
    expenses_pct?: string | null;
    monthly_emis?: string | null;
    emis_pct?: string | null;
    emi_note?: string | null;
    monthly_savings?: string | null;
    savings_pct?: string | null;
    prepayment_pct?: string | null;
    monthly_surplus?: string | null;
    comment?: string | null;
  };
  position: {
    total_assets?: string | null;
    total_liabilities?: string | null;
    net_worth?: string | null;
  };
  /** Every holding by kind, in a fixed order (absent kinds are left out). */
  assets?: { total: string; categories: AssetCategory[] };
  /** Every loan with its prepayment advice; null when the client has none. */
  liabilities?: LiabilitiesPreview | null;
  /** Every planned goal (retirement included), in priority order. */
  goals?: GoalDetail[] | null;
  /** Policies by kind, plus the life-cover gap. */
  policies?: PoliciesPreview | null;
  /** Monthly cash flow year by year to retirement, with what changes each year. */
  journey?: JourneyPreview | null;
  allocation: {
    rows: { label: string; value?: string | null; share?: string | null }[];
    comment?: string | null;
  };
  /** Every page of the downloaded deck, keyed by template slide number. */
  slides?: DeckSlide[];
};

const DASH = "—";
const show = (v: string | number | null | undefined) => (v == null || v === "" ? DASH : String(v));
const pctNum = (v: string | null | undefined) => {
  const n = parseFloat(String(v ?? "").replace("%", ""));
  return Number.isFinite(n) && n > 0 ? n : 0;
};

function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("rounded-xl border border-border bg-surface p-5", className)}>{children}</div>;
}

function Caption({ children }: { children: ReactNode }) {
  return <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{children}</p>;
}

function Comment({ children }: { children: ReactNode }) {
  return (
    <p className="mt-4 border-l-2 border-blue-200 pl-3 text-sm leading-relaxed text-body dark:border-blue-900">
      {children}
    </p>
  );
}

/* ── 1 · Cover: client, spouse and kids in one glass card ─── */
type FactItem = { icon: typeof Bank; label: string; value: string; sub?: string | null };
type PersonTab = "Client" | "Spouse" | "Kids";

function GlassFacts({ items }: { items: FactItem[] }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {items.map(({ icon: Icon, label, value, sub }) => (
        <div key={label} className="flex items-center gap-3 rounded-lg bg-white/[0.08] px-3.5 py-2.5 ring-1 ring-inset ring-white/10 backdrop-blur-sm">
          <Icon size={20} weight="duotone" className="shrink-0 text-blue-200" />
          <div className="min-w-0">
            <p className="text-[11px] text-blue-100/80">{label}</p>
            <p className="truncate text-sm font-semibold">{value}</p>
            {sub ? <p className="truncate text-[11px] text-blue-100/70">{sub}</p> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

const yrs = (age: number | string | null | undefined) => (age == null || age === "" ? null : `${age} yrs`);
const joined = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ") || DASH;

function clientFacts(p: DeckPreview["personal"]): FactItem[] {
  const items: FactItem[] = [
    { icon: Cake, label: "Date of birth", value: p.client_dob || DASH, sub: yrs(p.client_age) },
    { icon: CalendarBlank, label: "Retires", value: p.retirement_year ? `${p.retirement_year} · at ${show(p.retirement_age)}` : show(p.retirement_age) },
    { icon: HourglassMedium, label: "Investment horizon", value: p.years_to_retirement ? `${p.years_to_retirement} yrs to retirement` : DASH },
    { icon: Gauge, label: "Risk appetite", value: show(p.risk_appetite) },
  ];
  if (p.desired_annuity) items.push({ icon: Wallet, label: "Desired retirement income", value: p.desired_annuity });
  if (p.organization) items.push({ icon: Briefcase, label: "Organisation", value: p.organization });
  return items;
}

function spouseFacts(s: NonNullable<DeckPreview["personal"]["spouse"]>): FactItem[] {
  const items: FactItem[] = [
    { icon: Cake, label: "Date of birth", value: s.dob || DASH, sub: yrs(s.age) },
    ...s.holdings.map((h) => ({ icon: Bank, label: h.label, value: h.value ?? DASH })),
  ];
  if (s.pf_monthly) items.push({ icon: Wallet, label: "PF contribution", value: `${s.pf_monthly} / month` });
  return items;
}

function childFacts(c: KidDetail): FactItem[] {
  const items: FactItem[] = [{ icon: Cake, label: "Date of birth", value: c.dob || DASH, sub: joined(yrs(c.age), c.gender) }];
  if (c.ug) items.push({ icon: GraduationCap, label: "Undergraduate", value: joined(c.ug.stream, c.ug.destination), sub: c.ug.target ? `Target ${c.ug.target}` : null });
  if (c.pg) items.push({ icon: GraduationCap, label: "Postgraduate", value: joined(c.pg.stream, c.pg.destination), sub: c.pg.target ? `Target ${c.pg.target}` : null });
  for (const s of c.savings) items.push({ icon: PiggyBank, label: s.label, value: s.value ?? DASH });
  return items;
}

function family(p: DeckPreview["personal"]) {
  const spouse = p.spouse ?? (p.spouse_name ? { name: p.spouse_name, dob: null, age: null, holdings: [] } : null);
  const kids: KidDetail[] =
    p.children_detail ?? (p.children ?? []).map((c) => ({ name: c.name, age: c.age, savings: [] }));
  return { spouse, kids };
}

function Cover({ d, who }: { d: DeckPreview; who: PersonTab }) {
  const p = d.personal;
  const { spouse, kids } = family(p);
  const heading =
    who === "Spouse" ? show(spouse?.name) : who === "Kids" ? kids.map((k) => k.name).join(" & ") : show(d.cover.client_display_name);
  const eyebrow =
    who === "Spouse" ? "Spouse details" : who === "Kids" ? (kids.length > 1 ? "Children's details" : "Child's details") : "Goal based planning · Prepared for";

  return (
    <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-navy-900 via-blue-900 to-blue-700 px-6 py-6 text-white">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/armstrong-mark.svg" alt="" aria-hidden className="pointer-events-none absolute -right-8 -top-10 h-52 w-52 opacity-[0.08] brightness-0 invert" />
      <div className="relative flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-blue-200">{eyebrow}</p>
          <p className="mt-1.5 font-display text-[1.6rem] font-semibold leading-tight tracking-[-0.02em]">{heading}</p>
        </div>
        <div className="text-right">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-blue-200">Review date</p>
          <p className="mt-1 text-sm font-semibold">{show(d.cover.review_date)}</p>
        </div>
      </div>

      <div className="relative mt-5">
        {who === "Client" && <GlassFacts items={clientFacts(p)} />}
        {who === "Spouse" && spouse && <GlassFacts items={spouseFacts(spouse)} />}
        {who === "Kids" && (
          <div className="space-y-4">
            {kids.map((c) => (
              <div key={c.name}>
                {kids.length > 1 && <p className="mb-2 text-sm font-semibold text-blue-50">{c.name}</p>}
                <GlassFacts items={childFacts(c)} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── 2 · Financial goals, in the priority order set for the plan ── */
function Personal({ d }: { d: DeckPreview }) {
  const p = d.personal;
  const ranked = p.goals_by_priority ?? [];
  return (
    <Panel>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <Caption>Financial goals · by priority</Caption>
        {p.goal_order_source === "advisor" && <span className="text-xs text-muted-foreground">Order set by advisor</span>}
      </div>
      {ranked.length ? (
        <ol className="mt-3 divide-y divide-border">
          {ranked.map((g, i) => (
            <li key={`${g.rank}-${g.name}`} className="flex items-center gap-3 py-2.5">
              <span
                className={cn(
                  "figure flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                  i === 0 ? "bg-blue-600 text-white" : "bg-blue-50 text-blue-800 dark:bg-blue-950/60 dark:text-blue-200",
                )}
              >
                {g.rank}
              </span>
              <p className="min-w-0 flex-1 truncate text-sm font-semibold text-heading">{g.name}</p>
              {g.corpus && <span className="figure hidden text-sm text-body sm:inline">{g.corpus}</span>}
              {g.year && (
                <span className="figure rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold text-blue-800 dark:bg-blue-950/60 dark:text-blue-200">
                  {g.year}
                </span>
              )}
            </li>
          ))}
        </ol>
      ) : p.goals?.length ? (
        <ol className="mt-3 divide-y divide-border">
          {p.goals.map((g, i) => (
            <li key={g.name} className="flex items-center gap-3 py-2.5">
              <span className="figure flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-semibold text-blue-800 dark:bg-blue-950/60 dark:text-blue-200">
                {i + 1}
              </span>
              <p className="min-w-0 flex-1 truncate text-sm font-semibold text-heading">{g.name}</p>
              <span className="figure text-[11px] font-semibold text-blue-800 dark:text-blue-200">{g.years}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">No goals with a target year.</p>
      )}
    </Panel>
  );
}

/* ── 3 · Monthly income & surplus ──────────────────────────── */
const FLOW_COLORS = {
  expenses: "bg-navy-800 dark:bg-blue-300",
  emis: "bg-amber-400",
  prepayments: "bg-blue-300 dark:bg-blue-700",
  savings: "bg-green-500",
  surplus: "bg-ink-200 dark:bg-raised",
};

function CashFlow({ d }: { d: DeckPreview }) {
  const c = d.cashflow;
  const parts = [
    { key: "expenses", label: "Household expenses", pct: pctNum(c.expenses_pct) },
    { key: "emis", label: "Loan EMIs", pct: pctNum(c.emis_pct) },
    { key: "prepayments", label: "Prepayment reserve", pct: pctNum(c.prepayment_pct) },
    { key: "savings", label: "Savings & investments", pct: pctNum(c.savings_pct) },
  ].filter((x) => x.pct > 0) as { key: keyof typeof FLOW_COLORS; label: string; pct: number }[];
  const used = parts.reduce((a, x) => a + x.pct, 0);
  if (used > 0 && used < 100) parts.push({ key: "surplus", label: "Unallocated", pct: 100 - used });
  const scale = Math.max(100, used);

  const tiles: { label: string; value: string; note?: string; dot: string }[] = [
    { label: "Gross income", value: show(c.gross_monthly_income), note: "a month, household", dot: "bg-blue-600" },
    { label: "Household expenses", value: show(c.monthly_expenses), note: c.expenses_pct ? `${c.expenses_pct} of income` : undefined, dot: FLOW_COLORS.expenses },
    { label: "Loan EMIs", value: show(c.monthly_emis), note: c.emi_note ?? undefined, dot: FLOW_COLORS.emis },
    { label: "Committed savings", value: show(c.monthly_savings), note: c.savings_pct ? `${c.savings_pct} of income` : undefined, dot: FLOW_COLORS.savings },
  ];

  return (
    <Panel>
      <div className="grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label}>
            <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <span className={cn("h-2 w-2 rounded-sm", t.dot)} aria-hidden />
              {t.label}
            </p>
            <p className="figure mt-1 text-lg font-semibold text-heading">{t.value}</p>
            {t.note ? <p className="text-xs text-muted-foreground first-letter:uppercase">{t.note}</p> : null}
          </div>
        ))}
      </div>

      {parts.length > 0 && (
        <div className="mt-5">
          <div className="flex h-3 overflow-hidden rounded-full bg-muted" role="img" aria-label="Where each month's income goes">
            {parts.map((x) => (
              <div
                key={x.key}
                title={`${x.label}: ${Math.round(x.pct)}%`}
                className={cn("h-full transition-[width] duration-700 first:rounded-l-full last:rounded-r-full", FLOW_COLORS[x.key])}
                style={{ width: `${(x.pct / scale) * 100}%` }}
              />
            ))}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
            {parts.map((x) => (
              <span key={x.key} className="inline-flex items-center gap-1.5">
                <span className={cn("h-2 w-2 rounded-sm", FLOW_COLORS[x.key])} aria-hidden />
                {x.label}
                <span className="figure font-semibold text-body">{Math.round(x.pct)}%</span>
              </span>
            ))}
            <span className="ml-auto inline-flex items-center gap-1.5">
              Unallocated surplus <span className="figure font-semibold text-heading">{show(c.monthly_surplus)}</span>
            </span>
          </div>
        </div>
      )}
      {c.comment ? <Comment>{c.comment}</Comment> : null}
    </Panel>
  );
}

/* ── 4 · Where you stand today  +  5 · Allocation snapshot ─── */
function Position({ d }: { d: DeckPreview }) {
  const p = d.position;
  const rows = d.allocation.rows;
  const max = Math.max(1, ...rows.map((r) => pctNum(r.share)));
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
      <Panel className="flex flex-col">
        <Caption>Where you stand today</Caption>
        <div className="mt-4 space-y-4">
          <div>
            <p className="text-xs font-medium text-muted-foreground">Total assets</p>
            <p className="figure mt-0.5 text-xl font-semibold text-heading">{show(p.total_assets)}</p>
          </div>
          <div>
            <p className="text-xs font-medium text-muted-foreground">Liabilities</p>
            <p className="figure mt-0.5 text-xl font-semibold text-red-600 dark:text-red-400">{show(p.total_liabilities)}</p>
          </div>
        </div>
        <div className="mt-auto pt-5">
          <div className="rounded-lg bg-green-50 px-4 py-3 ring-1 ring-inset ring-green-100 dark:bg-green-950/40 dark:ring-green-900">
            <p className="text-xs font-medium text-green-800 dark:text-green-300">Net worth</p>
            <p className="figure mt-0.5 text-2xl font-semibold text-green-900 dark:text-green-200">{show(p.net_worth)}</p>
          </div>
        </div>
      </Panel>
      <Panel>
        <Caption>Current assets</Caption>
        {rows.length ? (
          <ul className="mt-3 space-y-2.5">
            {rows.map((r, i) => (
              <li key={r.label} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_5.5rem_2.75rem] items-center gap-3 text-sm">
                <span className="truncate font-medium text-heading">{r.label}</span>
                <span className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <span
                    className={cn("block h-full rounded-full", i === 0 ? "bg-blue-700 dark:bg-blue-400" : "bg-blue-400 dark:bg-blue-600")}
                    style={{ width: `${Math.max(2, (pctNum(r.share) / max) * 100)}%` }}
                  />
                </span>
                <span className="figure text-right text-body">{show(r.value)}</span>
                <span className="figure text-right font-semibold text-heading">{show(r.share)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">No assets recorded.</p>
        )}
        {d.allocation.comment ? <Comment>{d.allocation.comment}</Comment> : null}
      </Panel>
    </div>
  );
}

/* ── Assets: one summary donut, then a section per kind of asset ── */
type AssetKey = "liquid" | "fixed" | "ssy" | "rsu" | "esops" | "retirement";

/** Fixed slot per category (dataviz default palette, validated light + dark), so a colour never moves. */
const ASSET_STYLE: Record<AssetKey, { light: string; dark: string; icon: typeof Bank; blurb: string }> = {
  liquid: { light: "#257de0", dark: "#338ced", icon: Drop, blurb: "Money that can be drawn on for goals within days." },
  fixed: { light: "#f47230", dark: "#e76624", icon: Buildings, blurb: "Property and long-held investments that are slow to sell." },
  ssy: { light: "#00b894", dark: "#00a888", icon: HandCoins, blurb: "Sukanya Samriddhi accounts held for a daughter's future." },
  rsu: { light: "#f2a600", dark: "#d28e05", icon: Certificate, blurb: "Restricted stock units — counted at the value vested today." },
  esops: { light: "#ee7fac", dark: "#e24d8b", icon: Briefcase, blurb: "Employee stock options — vested options are counted." },
  retirement: { light: "#008a17", dark: "#0aac23", icon: PiggyBank, blurb: "Provident and pension funds, locked until retirement." },
};

/** Deck pages that belong inside each category's section. */
const ASSET_SLIDES: Partial<Record<AssetKey, number[]>> = { liquid: [20, 37], ssy: [33], retirement: [35, 36, 38] };

const swatch = (key: AssetKey) =>
  ({ "--c": ASSET_STYLE[key].light, "--cd": ASSET_STYLE[key].dark }) as CSSProperties;

function AssetDonut({ cats, total, hover, onHover }: {
  cats: AssetCategory[];
  total: string;
  hover: AssetKey | null;
  onHover: (k: AssetKey | null) => void;
}) {
  const R = 78;
  const C = 2 * Math.PI * R;
  const sum = cats.reduce((a, c) => a + c.amount, 0) || 1;
  const gap = cats.length > 1 ? 2.5 : 0;
  let start = 0;
  const focus = cats.find((c) => c.key === hover);
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[15rem]">
      <svg viewBox="0 0 200 200" className="h-full w-full -rotate-90" role="img" aria-label={`Assets ${total}`}>
        <circle cx="100" cy="100" r={R} fill="none" strokeWidth="26" className="stroke-muted" />
        {cats.map((c) => {
          const len = (c.amount / sum) * C;
          const seg = Math.max(1.5, len - gap);
          const el = (
            <circle
              key={c.key}
              cx="100"
              cy="100"
              r={R}
              fill="none"
              strokeWidth={hover === c.key ? 32 : 26}
              strokeDasharray={`${seg} ${C - seg}`}
              strokeDashoffset={-start}
              style={swatch(c.key)}
              className={cn(
                "cursor-pointer stroke-[var(--c)] transition-[stroke-width,opacity] duration-200 dark:stroke-[var(--cd)]",
                hover && hover !== c.key && "opacity-40",
              )}
              onMouseEnter={() => onHover(c.key)}
              onMouseLeave={() => onHover(null)}
            >
              <title>{`${c.label}: ${c.value} (${c.share})`}</title>
            </circle>
          );
          start += len;
          return el;
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{focus ? focus.label : "Total assets"}</p>
        <p className="figure mt-1 text-xl font-semibold text-heading">{focus ? focus.value : total}</p>
        {focus && <p className="figure text-xs font-medium text-muted-foreground">{focus.share} of assets</p>}
      </div>
    </div>
  );
}

function AssetSummary({ d }: { d: DeckPreview }) {
  const a = d.assets!;
  const [hover, setHover] = useState<AssetKey | null>(null);
  const goTo = useGoToSection();
  const p = d.position;
  return (
    <div className="space-y-4">
      <Panel>
        <Caption>Asset mix</Caption>
        <div className="mt-4 grid items-center gap-6 md:grid-cols-[15rem_minmax(0,1fr)]">
          <AssetDonut cats={a.categories} total={a.total} hover={hover} onHover={setHover} />
          <ul className="divide-y divide-border">
            {a.categories.map((c) => (
              <li key={c.key}>
                <button
                  type="button"
                  onMouseEnter={() => setHover(c.key)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(c.key)}
                  onBlur={() => setHover(null)}
                  onClick={() => goTo(`asset-${c.key}`)}
                  className={cn(
                    "group grid w-full grid-cols-[0.75rem_minmax(0,1fr)_auto_3rem_1rem] items-center gap-3 rounded-md px-2 py-2.5 text-left text-sm transition-colors",
                    hover === c.key ? "bg-canvas" : "hover:bg-canvas",
                  )}
                >
                  <span style={swatch(c.key)} className="h-3 w-3 rounded-full bg-[var(--c)] dark:bg-[var(--cd)]" aria-hidden />
                  <span className="truncate font-medium text-heading">{c.label}</span>
                  <span className="figure text-right text-body">{c.value}</span>
                  <span className="figure text-right font-semibold text-heading">{c.share}</span>
                  <CaretRight size={14} className="text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </Panel>
      <div className="grid gap-3 sm:grid-cols-3">
        <Panel className="py-4">
          <p className="text-xs font-medium text-muted-foreground">Total assets</p>
          <p className="figure mt-0.5 text-lg font-semibold text-heading">{show(p.total_assets ?? a.total)}</p>
        </Panel>
        <Panel className="py-4">
          <p className="text-xs font-medium text-muted-foreground">Liabilities</p>
          <p className="figure mt-0.5 text-lg font-semibold text-red-600 dark:text-red-400">{show(p.total_liabilities)}</p>
        </Panel>
        <Panel className="border-green-100 bg-green-50 py-4 dark:border-green-900 dark:bg-green-950/40">
          <p className="text-xs font-medium text-green-800 dark:text-green-300">Net worth</p>
          <p className="figure mt-0.5 text-lg font-semibold text-green-900 dark:text-green-200">{show(p.net_worth)}</p>
        </Panel>
      </div>
      {d.allocation.comment ? <Comment>{d.allocation.comment}</Comment> : null}
    </div>
  );
}

function AssetCategoryView({ c }: { c: AssetCategory }) {
  const st = ASSET_STYLE[c.key];
  return (
    <Panel>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <span style={swatch(c.key)} className="h-2.5 w-2.5 rounded-full bg-[var(--c)] dark:bg-[var(--cd)]" aria-hidden />
            {st.blurb}
          </p>
          <p className="figure mt-2 text-2xl font-semibold text-heading">{c.value}</p>
        </div>
        <div className="text-right">
          <p className="figure text-lg font-semibold text-heading">{c.share}</p>
          <p className="text-xs text-muted-foreground">of total assets</p>
        </div>
      </div>
      <ul className="mt-4 divide-y divide-border border-t border-border">
        {c.items.map((i, n) => (
          <li key={`${i.label}-${n}`} className="flex items-center justify-between gap-4 py-2.5 text-sm">
            <div className="min-w-0">
              <p className="truncate font-medium text-heading">{i.label}</p>
              {i.detail && <p className="truncate text-xs text-muted-foreground">{i.detail}</p>}
            </div>
            <span className="figure shrink-0 text-body">{i.value}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function AssetSections({ d, ssyDetail }: { d: DeckPreview; ssyDetail?: ReactNode }) {
  const slides = d.slides ?? [];
  return (
    <>
      <NavSection id="asset-summary" label="Summary" icon={ChartPieSlice} group="Assets" order={39}>
        <SectionTitle icon={ChartPieSlice} tone="blue">Asset summary</SectionTitle>
        <AssetSummary d={d} />
      </NavSection>
      {d.assets!.categories.map((c, i) => {
        const st = ASSET_STYLE[c.key];
        return (
          <NavSection key={c.key} id={`asset-${c.key}`} label={c.label} icon={st.icon} group="Assets" order={41 + i}>
            <SectionTitle icon={st.icon} tone="blue">{c.label}</SectionTitle>
            <AssetCategoryView c={c} />
            {slides
              .filter((s) => ASSET_SLIDES[c.key]?.includes(s.n))
              .map((s, k) => <DeckSlideBody key={`${s.n}-${k}`} slide={s} title={s.n === 33 ? "Projection to maturity" : undefined} />)}
            {c.key === "ssy" && ssyDetail ? <div className="mt-7">{ssyDetail}</div> : null}
          </NavSection>
        );
      })}
    </>
  );
}

/** An older backend without `liabilities` still ships the deck's own loan pages. */
function hasLoanPages(d: DeckPreview) {
  return (d.slides ?? []).some((s) => LIABILITY_SLIDES.has(s.n));
}

/** Deck pages drawn inside the asset and loan sections (6 is the old bucket page the asset summary replaces). */
function drawnElsewhere(d: DeckPreview): Set<number> {
  const out = new Set<number>();
  if (d.assets?.categories.length) {
    out.add(6);
    for (const c of d.assets.categories) for (const n of ASSET_SLIDES[c.key] ?? []) out.add(n);
  }
  if (d.liabilities?.loans.length) for (const n of LIABILITY_SLIDES) out.add(n);
  if (d.goals?.length) for (const n of GOAL_SLIDES) out.add(n);
  if (d.policies) for (const n of POLICY_SLIDES) out.add(n);
  if (d.journey?.years.length) for (const n of CASHFLOW_SLIDES) out.add(n);
  return out;
}

/**
 * Slides 1–5 of the client deck as navigator sections (client snapshot). While the figures
 * load, or if they fail, one placeholder section stands in for all three.
 */
export function PlanDeckSections({
  preview,
  loading,
  error,
  onRetry,
  group = "Client snapshot",
  ssyDetail,
  hideEmptyLiabilities,
}: {
  preview: DeckPreview | null;
  loading: boolean;
  error: string | null;
  onRetry?: () => void;
  group?: string;
  /** The SSY tracker, drawn inside the Sukanya Samriddhi section. */
  ssyDetail?: ReactNode;
  /** The plan has its own loan table, so no "no loans" placeholder. */
  hideEmptyLiabilities?: boolean;
}) {
  if (!preview) {
    if (!loading && !error) return null;
    return (
      <NavSection id="deck-overview" label="Client overview" icon={IdentificationCard} group={group} order={10}>
        {loading ? (
          <div className="space-y-3" aria-busy="true" aria-label="Loading plan overview">
            <div className="h-36 animate-pulse rounded-xl bg-muted" />
            <div className="grid gap-3 lg:grid-cols-2">
              <div className="h-44 animate-pulse rounded-xl bg-muted" />
              <div className="h-44 animate-pulse rounded-xl bg-muted" />
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-canvas px-4 py-3 text-sm text-muted-foreground">
            <span>The plan overview could not be loaded: {error}</span>
            {onRetry ? (
              <button
                type="button"
                onClick={onRetry}
                className="rounded-md px-2.5 py-1 text-sm font-semibold text-blue-700 transition-colors hover:bg-surface dark:text-blue-300"
              >
                Retry
              </button>
            ) : null}
          </div>
        )}
      </NavSection>
    );
  }
  return (
    <>
      <NavSection id="deck-personal" label="Personal details" icon={IdentificationCard} group={group} order={10}>
        <Cover d={preview} who="Client" />
        <div className="mt-4">
          <Personal d={preview} />
        </div>
      </NavSection>
      {family(preview.personal).spouse ? (
        <NavSection id="deck-spouse" label="Spouse details" icon={Heart} group={group} order={11}>
          <Cover d={preview} who="Spouse" />
        </NavSection>
      ) : null}
      {family(preview.personal).kids.length ? (
        <NavSection id="deck-kids" label="Kids details" icon={Baby} group={group} order={12}>
          <Cover d={preview} who="Kids" />
        </NavSection>
      ) : null}
      {preview.journey?.years.length ? (
        <CashflowSections j={preview.journey} slides={preview.slides ?? []} thisMonth={<CashFlow d={preview} />} />
      ) : (
        <NavSection id="deck-cashflow" label="Monthly income & surplus" icon={Wallet} group="Cashflow" order={30}>
          <SectionTitle icon={Wallet} tone="green">Monthly income &amp; surplus</SectionTitle>
          <CashFlow d={preview} />
        </NavSection>
      )}
      {preview.goals?.length ? <GoalSections goals={preview.goals} slides={preview.slides ?? []} /> : null}
      {preview.policies ? <PolicySections p={preview.policies} slides={preview.slides ?? []} /> : null}
      {preview.assets?.categories.length ? (
        <AssetSections d={preview} ssyDetail={ssyDetail} />
      ) : (
        <NavSection id="deck-position" label="Net worth & current assets" icon={Scales} group="Assets" order={40}>
          <SectionTitle icon={Scales} tone="blue">Current assets &amp; liabilities</SectionTitle>
          <Position d={preview} />
        </NavSection>
      )}
      {preview.liabilities?.loans.length ? (
        <LiabilitySections l={preview.liabilities} slides={preview.slides ?? []} />
      ) : !hasLoanPages(preview) && !hideEmptyLiabilities ? (
        <NoLiabilitiesSection />
      ) : null}
      {preview.slides?.length ? <DeckSlideSections slides={preview.slides} skip={drawnElsewhere(preview)} /> : null}
    </>
  );
}
