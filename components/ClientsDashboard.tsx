"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { useCopilotAction, useCopilotReadable } from "@copilotkit/react-core";
import { SearchResults } from "./generative-ui/SearchResults";
import { CurrentDateTool } from "./generative-ui/CurrentDateTool";
import {
  FinancialPlanPanel,
  type AppliedRates,
  type PlanTab,
  type PlanSummary,
  type PlanOverrides,
  type RsuPortfolioPreviewEntry,
  emptyAppliedRates,
} from "./FinancialPlanPanel";
import { DashboardSidebar } from "./DashboardSidebar";
import { IntakeStartCards } from "./IntakeStartCards";
import { IconTile, SectionLabel, SectionTitle, type Tone } from "./ui/SectionHeading";
import { SlidingTabs } from "./ui/SlidingTabs";
import { ChartTooltipCard } from "./ui/ChartTooltip";

const CHART_MODES = ["detailed", "liquid"] as const;
const WORKSPACE_VIEWS = ["plan", "details"] as const;
type WorkspaceView = (typeof WORKSPACE_VIEWS)[number];
const WORKSPACE_VIEW_META: Record<WorkspaceView, [typeof PresentationChart, Tone, string]> = {
  plan: [PresentationChart, "blue", "Financial plan"],
  details: [IdentificationCard, "navy", "Client details"],
};
import { cn } from "@/lib/utils";
import { Baby, Briefcase, ClipboardText, HandHeart, Info, IdentificationCard, PresentationChart, SquaresFour, SlidersHorizontal, Flag } from "@phosphor-icons/react";
import { SpouseDetailsPanel, spouseFromClientData, type SpouseData } from "./SpouseDetailsPanel";
import { RealEstateTable, type RealEstateProperty } from "./RealEstateTable";
import { MarriageGoalsSection, type MarriageGoalRow } from "./MarriageGoalsSection";
import { EducationPlanningSection } from "./EducationPlanningSection";
import { buildEducationPlanningBlocks, type EducationPlanningPreviewRow } from "@/lib/educationPlanningView";
import type { EducationTargetYears } from "@/lib/educationTargetYear";
import {
  buildPlanInputSnapshot,
  deriveRequiredPlanFields,
  nextPlanTabLabel,
  parseRateToDecimal,
  planInputsChanged,
  rateDecimalsMatch,
  validatePlanInputsComplete,
  type PlanInputSnapshot,
} from "@/lib/planInputValidation";
import {
  DEFAULT_RSU_GROWTH_RATE,
  projectRsuVestingTranches,
  sumProjectedRsuValue,
} from "@/lib/rsuProjection";

// ── Types ─────────────────────────────────────────────────────────────────────

interface ClientListItem { record_id: string; name: string }

interface FinancialSummary {
  monthly_salary: number;
  monthly_expenses_excl_emis: number;
  "other_income(rental/interest/other)": number;
  cash_at_bank?: number | null;
  bank_cash?: { total: number; investable: number; warnings: string[]; errors: string[] };
  lump_sum_available: number;
  emergency_fund_maintained: number;
  miscellaneous_kids_education_expenses_monthly: number;
  annual_vacation_expenses: number;
}

interface Child {
  child_name: string; child_dob: string; Gender: string;
  investments: { type: string; current_value: number; annual_contribution: number; commencement_date: string }[];
}

interface ClientDetail {
  record_id: string;
  client_data: {
    client_data: {
      name: string; pan: string; organization_name: string;
      date_of_birth: string; retirement_age: number;
      spouse_name: string; spouse_dob: string;
      spouse?: SpouseData;
      if_any_kids: boolean; children: Child[];
    };
    investment_details: {
      financial_summary: FinancialSummary[];
      real_estate_investment: RealEstateProperty[];
      retirement_investments: {
        epf: { current_value: number; employee_employer_contribution_monthly: number; interest_rate: number }[];
        ppf: { current_value: number; annual_contribution: number; interest_rate: number }[];
        nps: { current_value: number; monthly_contribution: number; maturity_year: string; expected_corpus_growth_rate?: number }[];
        ulip: { current_value: number }[];
      };
      bonds: { bond_name: string; invested_amount: number; interest_rate: number; tenure_years: number }[];
      mutual_funds: { current_value: number; expected_annual_return: number; sip_amount: number }[];
      direct_equity: { portfolio_value: number }[];
      reits: { current_value: number }[];
      pms_aif: { current_value: number }[];
      esops: { vested_esops_value: number; unvested_esops_value: number }[];
      rsu: { company_name: string; ticker: string; vesting_schedule: { year: string; vesting: number; no_shares: number }[] }[];
      fixed_deposits: { name_of_bank: string; principal_amount: number; interest_rate: number; maturity_date: string }[];
      ulips: { policy_name: string; commencement_date: string; annual_premium: number; premium_payment_term: number; policy_term: number; maturity_value: number; maturity_year: number; linked_goal: string }[];
      lic_policies: { policy_name: string; commencement_date: string; annual_premium: number; premium_payment_term: number; policy_period: number; maturity_value: number; linked_goal: string }[];
    };
    goal_warnings?: string[];
    financial_goals: { goal_name: string; capital_required_today: number; target_year: number }[];
    liabilities: { type: string; outstanding_balance: number; emi_amount: number; interest_rate: number }[];
    education_planning: {
      name_of_kid: string;
      dob: string;
      airtable_slot?: number;
      graduation_stream: string;
      graduation_destination: string;
      course_duration_ug?: number | null;
      fund_allocated_for_graduation?: number;
      post_graduation_stream: string;
      post_graduation_destination: string;
      course_duration_pg?: number | null;
    }[];
    life_insurance: { company_name: string; coverage_value: number }[];
    medical_insurance: { policy_type: string; company_name: string; coverage_value: number }[];
  };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function cashAmount(n?: number | null) {
  return n == null ? "Not provided" : n === 0 ? "\u20b90" : inr(n);
}

function inr(n: number | null | undefined): string {
  if (!n) return "—";
  if (n >= 1_00_00_000) return `₹${(n / 1_00_00_000).toFixed(2)}Cr`;
  if (n >= 1_00_000)    return `₹${(n / 1_00_000).toFixed(2)}L`;
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

function pct(r: number) { return r ? `${(r * 100).toFixed(2)}%` : "—"; }

function formatRateDisplay(decimal: number): string {
  const pct = decimal * 100;
  const trimmed = pct.toFixed(2).replace(/\.?0+$/, "");
  return `${trimmed}%`;
}

function decimalToPctInput(rate: number): string {
  return (rate * 100).toFixed(2);
}

function buildPlanChangeEntries(
  original: AppliedRates,
  applied: AppliedRates,
): string[] {
  const entries: string[] = [];
  if (
    original.epf != null &&
    applied.epf != null &&
    !rateDecimalsMatch(original.epf, applied.epf)
  ) {
    entries.push(
      `EPF ${formatRateDisplay(original.epf)} → ${formatRateDisplay(applied.epf)}`,
    );
  }
  if (
    original.ppf != null &&
    applied.ppf != null &&
    !rateDecimalsMatch(original.ppf, applied.ppf)
  ) {
    entries.push(
      `PPF ${formatRateDisplay(original.ppf)} → ${formatRateDisplay(applied.ppf)}`,
    );
  }
  if (
    original.nps != null &&
    applied.nps != null &&
    !rateDecimalsMatch(original.nps, applied.nps)
  ) {
    entries.push(
      `NPS ${formatRateDisplay(original.nps)} → ${formatRateDisplay(applied.nps)}`,
    );
  }
  if (
    original.mfExpectedReturn != null &&
    applied.mfExpectedReturn != null &&
    !rateDecimalsMatch(original.mfExpectedReturn, applied.mfExpectedReturn)
  ) {
    entries.push(
      `MF return ${formatRateDisplay(original.mfExpectedReturn)} → ${formatRateDisplay(applied.mfExpectedReturn)}`,
    );
  }
  if (
    original.rsuGrowth != null &&
    applied.rsuGrowth != null &&
    !rateDecimalsMatch(original.rsuGrowth, applied.rsuGrowth)
  ) {
    entries.push(
      `RSU growth ${formatRateDisplay(original.rsuGrowth)} → ${formatRateDisplay(applied.rsuGrowth)}`,
    );
  }
  return entries;
}

function PlanChangeBanner({
  original,
  applied,
}: {
  original: AppliedRates;
  applied: AppliedRates;
}) {
  const entries = buildPlanChangeEntries(original, applied);
  if (entries.length === 0) return null;
  return (
    <div className="mb-2 flex flex-wrap items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 dark:border-amber-800/60 dark:bg-amber-950/30">
      <span className="text-[10px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
        Plan inputs changed
      </span>
      {entries.map((entry) => (
        <span
          key={entry}
          className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-950 dark:bg-amber-900/50 dark:text-amber-100"
        >
          {entry}
        </span>
      ))}
    </div>
  );
}

function syncEditableFromApplied(applied: AppliedRates): {
  epf: string;
  ppf: string;
  nps: string;
  mf: string;
  rsu: string;
} {
  return {
    epf: applied.epf != null ? decimalToPctInput(applied.epf) : "",
    ppf: applied.ppf != null ? decimalToPctInput(applied.ppf) : "",
    nps: applied.nps != null ? decimalToPctInput(applied.nps) : "",
    mf: applied.mfExpectedReturn != null ? decimalToPctInput(applied.mfExpectedReturn) : "",
    rsu: applied.rsuGrowth != null ? decimalToPctInput(applied.rsuGrowth) : "",
  };
}

function buildPlanOverridesForRun(
  edited: {
    epf: string;
    ppf: string;
    nps: string;
    mf: string;
    rsu: string;
  },
  baselines: AppliedRates,
  annuityInputs?: {
    desiredMonthlyAnnuity?: string;
    retirementAge?: string;
  },
): PlanOverrides | null {
  const overrides: PlanOverrides = {};
  const epf = parseRateToDecimal(edited.epf);
  if (epf !== null && baselines.epf !== null && !rateDecimalsMatch(epf, baselines.epf)) {
    overrides.epf_rate = epf;
  }
  const ppf = parseRateToDecimal(edited.ppf);
  if (ppf !== null && baselines.ppf !== null && !rateDecimalsMatch(ppf, baselines.ppf)) {
    overrides.ppf_rate = ppf;
  }
  const nps = parseRateToDecimal(edited.nps);
  if (nps !== null && baselines.nps !== null && !rateDecimalsMatch(nps, baselines.nps)) {
    overrides.nps_rate = nps;
  }
  const mf = parseRateToDecimal(edited.mf);
  if (
    mf !== null &&
    baselines.mfExpectedReturn != null &&
    !rateDecimalsMatch(mf, baselines.mfExpectedReturn)
  ) {
    overrides.mf_expected_return = mf;
  }
  const rsu = parseRateToDecimal(edited.rsu);
  if (
    rsu !== null &&
    baselines.rsuGrowth != null &&
    !rateDecimalsMatch(rsu, baselines.rsuGrowth)
  ) {
    overrides.rsu_growth_rate = rsu;
  }
  const annuityRaw = annuityInputs?.desiredMonthlyAnnuity?.trim();
  if (annuityRaw) {
    const annuity = Number(annuityRaw);
    if (Number.isFinite(annuity) && annuity > 0) {
      overrides.desired_monthly_annuity = annuity;
    }
  }
  const retirementAgeRaw = annuityInputs?.retirementAge?.trim();
  if (retirementAgeRaw) {
    const retirementAge = Number(retirementAgeRaw);
    if (Number.isFinite(retirementAge) && retirementAge > 0) {
      overrides.retirement_age = Math.round(retirementAge);
    }
  }
  return Object.keys(overrides).length > 0 ? overrides : null;
}

type RsuTickerPrice = {
  price_usd: number;
  price_inr: number;
  usd_to_inr_rate: number;
  scrape_date: string;
};

type RsuMarketMeta = {
  last_update: string | null;
  scrape_date: string | null;
  usd_to_inr_rate: number | null;
  ticker_count?: number;
  parquet_ok?: boolean;
  parquet_row_count?: number;
  parquet_exists?: boolean;
};

// ── Sub-components ────────────────────────────────────────────────────────────

function KvGrid({ items }: { items: Record<string, string | number | null | undefined> }) {
  return (
    <dl className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {Object.entries(items).map(([k, v]) => (
        <div key={k} className="rounded-xl border border-border bg-surface px-4 py-3">
          <dt className="mb-1 text-xs font-medium text-muted-foreground">{k}</dt>
          <dd className="break-words text-sm font-semibold text-heading">{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

function DataTable({ rows }: { rows: Record<string, ReactNode>[] }) {
  if (!rows.length) return <p className="text-sm italic text-muted-foreground">No data recorded.</p>;
  const cols = Object.keys(rows[0]);
  return (
    <div className="mb-2 overflow-x-auto rounded-xl border border-border">
      <table className="w-full border-collapse text-[13px]">
        <thead>
          <tr className="bg-muted/60">
            {cols.map(c => (
              <th key={c} className="whitespace-nowrap border-b border-border px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-border/70 transition-colors last:border-0 hover:bg-blue-50/40 dark:hover:bg-white/[0.03]">
              {cols.map(c => <td key={c} className="whitespace-nowrap px-4 py-2.5 text-body">{r[c] ?? "—"}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type MetricTone = "default" | "positive" | "negative" | "warning";
const METRIC_TONE: Record<MetricTone, string> = {
  default: "text-heading",
  positive: "text-green-700 dark:text-green-400",
  negative: "text-red-600 dark:text-red-400",
  warning: "text-amber-600 dark:text-amber-400",
};

function Metric({ label, value, tone = "default", children }: { label: string; value: string; tone?: MetricTone; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-surface px-4 py-3 transition-colors hover:border-blue-200 dark:hover:border-blue-900">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className={cn("figure mt-1 text-[1.05rem] font-semibold", METRIC_TONE[tone])}>{value}</p>
      {children}
    </div>
  );
}

/** Uppercase eyebrow used for card titles. */
function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground", className)}>{children}</p>;
}

function ageFromDob(dob: string | null | undefined): number | null {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

function initialsOf(name: string | null | undefined): string {
  const parts = (name ?? "").replace(/^(mr|mrs|ms|dr)\.?\s+/i, "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "—";
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0].slice(0, 2)).toUpperCase();
}

function InlineRateCell({
  value,
  baselineDecimal,
  onChange,
  onReset,
}: {
  value: string;
  baselineDecimal?: number | null;
  onChange: (v: string) => void;
  onReset: () => void;
}) {
  const parsed = parseRateToDecimal(value);
  const modified =
    baselineDecimal != null &&
    parsed !== null &&
    !rateDecimalsMatch(parsed, baselineDecimal);
  return (
    <div className="flex min-w-[5.5rem] items-center gap-1">
      <input
        type="text"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        title="Rate as percentage (e.g. 8.50 for 8.5%)"
        className={`w-14 rounded border px-1.5 py-0.5 text-xs font-semibold ${
          modified
            ? "border-amber-400 bg-amber-50 text-amber-950 dark:border-amber-600 dark:bg-amber-950/40 dark:text-amber-100"
            : "border-gray-200 bg-white text-gray-800 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
        }`}
      />
      <span className="text-[10px] text-gray-500 dark:text-gray-400">%</span>
      {modified && (
        <button
          type="button"
          onClick={onReset}
          className="text-[10px] font-semibold text-amber-700 hover:underline dark:text-amber-400"
          title="Reset to Airtable value"
        >
          ↺
        </button>
      )}
    </div>
  );
}

// ── Donut chart (canvas-based, no extra lib) ──────────────────────────────────
/** SVG path for one ring segment between two angles (radians, 0 = 12 o'clock, clockwise). */
function ringSegment(cx: number, cy: number, rOut: number, rIn: number, a0: number, a1: number): string {
  const pt = (r: number, a: number) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  // A full ring can't be one arc; split it in two halves.
  if (a1 - a0 >= Math.PI * 2 - 1e-6) {
    return [
      ringSegment(cx, cy, rOut, rIn, a0, a0 + Math.PI),
      ringSegment(cx, cy, rOut, rIn, a0 + Math.PI, a0 + Math.PI * 2),
    ].join(" ");
  }
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = pt(rOut, a0), [x1, y1] = pt(rOut, a1);
  const [x2, y2] = pt(rIn, a1), [x3, y3] = pt(rIn, a0);
  return `M${x0} ${y0} A${rOut} ${rOut} 0 ${large} 1 ${x1} ${y1} L${x2} ${y2} A${rIn} ${rIn} 0 ${large} 0 ${x3} ${y3} Z`;
}

function DonutChart({ slices }: { slices: { label: string; value: number; color: string }[] }) {
  const shown = slices.filter(s => s.value > 0);
  const total = shown.reduce((s, x) => s + x.value, 0);
  const [hover, setHover] = useState<number | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const SIZE = 184, C = SIZE / 2, R_OUT = 86, R_IN = 60;
  let acc = 0;
  const arcs = shown.map(s => {
    const a0 = (acc / total) * Math.PI * 2;
    acc += s.value;
    const a1 = (acc / total) * Math.PI * 2;
    return { ...s, a0, a1, mid: (a0 + a1) / 2 };
  });
  const active = hover != null ? arcs[hover] : null;

  const track = (e: ReactMouseEvent) => {
    const r = boxRef.current?.getBoundingClientRect();
    if (r) setTip({ x: e.clientX - r.left, y: e.clientY - r.top });
  };
  const clear = () => { setHover(null); setTip(null); };

  return (
    <div className="flex w-full flex-col items-center">
      <div ref={boxRef} className="relative h-[184px] w-[184px]" onMouseLeave={clear}>
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="h-full w-full overflow-visible" role="img" aria-label="Portfolio allocation">
          {arcs.map((a, i) => {
            const lift = hover === i ? 3 : 0;
            return (
              <path
                key={a.label}
                d={ringSegment(C, C, R_OUT, R_IN, a.a0, a.a1)}
                fill={a.color}
                stroke="var(--color-surface, #fff)"
                strokeWidth={2}
                strokeLinejoin="round"
                onMouseEnter={() => setHover(i)}
                onMouseMove={track}
                className="cursor-pointer transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                style={{
                  transform: `translate(${Math.sin(a.mid) * lift}px, ${-Math.cos(a.mid) * lift}px)`,
                  opacity: hover == null || hover === i ? 1 : 0.55,
                }}
              />
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-10 text-center">
          <span className="text-[11px] font-medium text-muted-foreground">Total</span>
          <span className="figure-display text-xl text-heading">{inr(total)}</span>
        </div>
        {active && tip ? (
          <div
            className="pointer-events-none absolute z-20 transition-[left,top] duration-150 ease-out"
            style={{ left: tip.x, top: tip.y, transform: "translate(-50%, calc(-100% - 10px))" }}
          >
            <ChartTooltipCard
              key={active.label}
              label={active.label}
              value={inr(active.value)}
              color={active.color}
              share={total ? active.value / total : null}
            />
          </div>
        ) : null}
      </div>
      <ul className="mt-5 grid w-full grid-cols-1 gap-y-0.5 text-xs" onMouseLeave={clear}>
        {arcs.map((s, i) => (
          <li
            key={s.label}
            onMouseEnter={() => setHover(i)}
            className={cn(
              "flex cursor-default items-center gap-2 rounded-md px-1.5 py-1 text-body transition-[background-color,opacity] duration-200",
              hover === i && "bg-canvas",
              hover != null && hover !== i && "opacity-50",
            )}
          >
            <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
            <span className="min-w-0 flex-1 truncate">{s.label}</span>
            <span className="figure font-semibold text-heading">{total ? `${Math.round((s.value / total) * 100)}%` : "—"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function findPlanRsuEntry(
  planPortfolio: RsuPortfolioPreviewEntry[] | null | undefined,
  ticker: string | undefined,
  companyName: string,
): RsuPortfolioPreviewEntry | undefined {
  if (!planPortfolio?.length) return undefined;
  const t = ticker?.trim().toUpperCase();
  return planPortfolio.find(
    (p) =>
      (t && p.ticker?.trim().toUpperCase() === t) ||
      (p.company_name &&
        p.company_name.trim().toLowerCase() === companyName.trim().toLowerCase()),
  );
}

// ── RSU accordion item ────────────────────────────────────────────────────────
function RsuCard({
  rsu,
  quote,
  growthRateDecimal,
  planEntry,
}: {
  rsu: ClientDetail["client_data"]["investment_details"]["rsu"][0];
  quote?: RsuTickerPrice;
  growthRateDecimal: number;
  planEntry?: RsuPortfolioPreviewEntry;
}) {
  const [open, setOpen] = useState(false);
  const totalShares = rsu.vesting_schedule.reduce(
    (s, v) => s + (v.no_shares || 0),
    0,
  );
  const usePlanTranches =
    planEntry?.tranches != null && planEntry.tranches.length > 0;

  const projected =
    !usePlanTranches && quote != null
      ? projectRsuVestingTranches(
          rsu.vesting_schedule,
          {
            price_usd: quote.price_usd,
            usd_to_inr_rate: quote.usd_to_inr_rate,
          },
          growthRateDecimal,
        )
      : [];
  const projectedByYear = new Map(projected.map((p) => [String(p.year), p]));

  const spotUsd = usePlanTranches
    ? planEntry?.price_usd_today
    : quote?.price_usd;
  const fxRate = usePlanTranches
    ? planEntry?.usd_to_inr_rate
    : quote?.usd_to_inr_rate;
  const totalRsuValue = usePlanTranches
    ? planEntry?.total_rsu_value_inr
    : projected.length > 0
      ? sumProjectedRsuValue(projected)
      : null;
  const availableToday = usePlanTranches
    ? planEntry?.amount_available_today
    : projected[0]?.trancheValueInr ?? null;

  const vestingByYear = new Map(
    rsu.vesting_schedule.map((v) => [String(v.year), v]),
  );

  const tableRows = usePlanTranches
    ? (planEntry!.tranches ?? []).map((t) => {
        const yearKey = String(t.year);
        const vest = vestingByYear.get(yearKey);
        const shares = t.no_shares ?? vest?.no_shares ?? 0;
        const priceInr = t.price_per_share_inr;
        const fx = fxRate ?? 0;
        const priceUsd =
          priceInr != null && fx > 0 ? priceInr / fx : null;
        return {
          Year: t.year,
          "Vesting %":
            vest?.vesting != null
              ? `${(vest.vesting * 100).toFixed(0)}%`
              : "—",
          Shares: shares ? shares.toLocaleString("en-IN") : "—",
          "Price (INR/share)":
            priceInr != null
              ? `₹${priceInr.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
              : "—",
          "Price (USD)":
            priceUsd != null ? `$${priceUsd.toFixed(2)}` : "—",
          "FX (USD→INR)": fxRate != null ? fxRate.toFixed(4) : "—",
          "Tranche value":
            t.tranche_value_inr != null ? inr(t.tranche_value_inr) : "—",
        };
      })
    : rsu.vesting_schedule.map((v) => {
        const shares = v.no_shares || 0;
        const row = projectedByYear.get(String(v.year));
        return {
          Year: v.year,
          "Vesting %":
            v.vesting != null ? `${(v.vesting * 100).toFixed(0)}%` : "—",
          Shares: shares ? shares.toLocaleString("en-IN") : "—",
          "Price (INR/share)": row
            ? `₹${row.pricePerShareInr.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
            : "—",
          "Price (USD)": row ? `$${row.priceUsd.toFixed(2)}` : "—",
          "FX (USD→INR)": row ? row.usdToInr.toFixed(4) : "—",
          "Tranche value": row ? inr(row.trancheValueInr) : "—",
        };
      });

  return (
    <div className="mb-2 overflow-hidden rounded-lg border border-gray-200 dark:border-gray-700">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between bg-blue-50 px-4 py-3 text-left hover:bg-blue-100 dark:bg-blue-950/40 dark:hover:bg-blue-950/60"
      >
        <span className="text-sm font-bold text-blue-900 dark:text-blue-200">
          {rsu.company_name}{" "}
          {rsu.ticker && (
            <span className="text-xs font-normal text-gray-500 dark:text-gray-400">
              ({rsu.ticker})
              {spotUsd != null && (
                <span className="ml-1 text-gray-600 dark:text-gray-300">
                  · ${spotUsd.toFixed(2)}
                  {fxRate != null && spotUsd != null && (
                    <span>
                      {" "}
                      · ₹
                      {(spotUsd * fxRate).toLocaleString("en-IN", {
                        maximumFractionDigits: 2,
                      })}
                      /share
                    </span>
                  )}
                </span>
              )}
            </span>
          )}
        </span>
        <span className="text-right text-xs text-gray-500 dark:text-gray-400">
          {totalShares.toLocaleString("en-IN")} shares · {rsu.vesting_schedule.length}{" "}
          tranches
          {availableToday != null && (
            <span className="block text-gray-600 dark:text-gray-300">
              Available today: {inr(availableToday)}
            </span>
          )}
          {totalRsuValue != null && (
            <span className="block font-semibold text-green-700 dark:text-green-400">
              Total RSU value: {inr(totalRsuValue)}
            </span>
          )}{" "}
          {open ? "▲" : "▼"}
        </span>
      </button>
      {open && (
        <div className="bg-gray-50 px-4 py-3 dark:bg-gray-900/50">
          {usePlanTranches ? (
            <p className="mb-2 rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200">
              Tranche values from last Make plan run
              {spotUsd != null && fxRate != null && (
                <span>
                  {" "}
                  (spot ${spotUsd.toFixed(2)}, USD/INR {fxRate.toFixed(4)}, growth{" "}
                  {(growthRateDecimal * 100).toFixed(2)}% between vest years)
                </span>
              )}
              .
            </p>
          ) : (
            quote && (
              <p className="mb-2 text-[10px] text-gray-500 dark:text-gray-400">
                Live market estimate — spot ${quote.price_usd.toFixed(2)}, USD/INR{" "}
                {quote.usd_to_inr_rate.toFixed(4)}, growth{" "}
                {(growthRateDecimal * 100).toFixed(2)}% p.a. between vest years (FX
                held flat). Run Make plan to lock values used in goal funding.
              </p>
            )
          )}
          <DataTable rows={tableRows} />
        </div>
      )}
    </div>
  );
}

function RsuSection({
  rsus,
  growthRatePct,
  growthBaselineDecimal,
  onGrowthRateChange,
  onGrowthRateReset,
  planRsuPortfolio,
}: {
  rsus: ClientDetail["client_data"]["investment_details"]["rsu"];
  growthRatePct: string;
  growthBaselineDecimal: number;
  onGrowthRateChange: (v: string) => void;
  onGrowthRateReset: () => void;
  planRsuPortfolio?: RsuPortfolioPreviewEntry[] | null;
}) {
  const growthRateDecimal =
    parseRateToDecimal(growthRatePct) ?? growthBaselineDecimal;
  const [prices, setPrices] = useState<Record<string, RsuTickerPrice>>({});
  const [meta, setMeta] = useState<RsuMarketMeta | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tickers = [
    ...new Set(
      rsus.map((r) => r.ticker?.trim().toUpperCase()).filter(Boolean) as string[],
    ),
  ];

  const applyMarketPayload = (data: {
    tickers?: Record<string, RsuTickerPrice>;
    usd_to_inr_rate?: number | null;
    scrape_date?: string | null;
    last_updated?: string | null;
    parquet_ok?: boolean;
    parquet_row_count?: number;
  }) => {
    const cache = data.tickers ?? {};
    const subset: Record<string, RsuTickerPrice> = {};
    for (const t of tickers) {
      if (cache[t]) subset[t] = cache[t];
    }
    setPrices(subset);
    setMeta({
      usd_to_inr_rate: data.usd_to_inr_rate ?? null,
      scrape_date: data.scrape_date ?? null,
      last_update: data.last_updated ?? null,
      parquet_ok: data.parquet_ok,
      parquet_row_count: data.parquet_row_count,
    });
  };

  const loadPrices = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/rsu-market-data");
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof data.detail === "string"
            ? data.detail
            : data.error || res.statusText,
        );
      }
      applyMarketPayload(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const refreshPrices = async () => {
    if (tickers.length === 0) return;
    setRefreshing(true);
    setError(null);
    try {
      const res = await fetch("/api/rsu-refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tickers }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof data.detail === "string"
            ? data.detail
            : data.error || res.statusText,
        );
      }
      applyMarketPayload(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadPrices();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rsus.map((r) => r.ticker).join(",")]);

  return (
    <>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-0.5 text-xs text-gray-600 dark:text-gray-400">
          <span className="font-semibold">Annual RSU price growth (%)</span>
          <div className="flex items-center gap-1">
            <input
              type="text"
              inputMode="decimal"
              value={growthRatePct}
              onChange={(e) => onGrowthRateChange(e.target.value)}
              placeholder="10"
              title="Annual share-price growth between vest years (e.g. 10 for 10%)"
              className="w-16 rounded border border-gray-200 bg-white px-2 py-1 text-xs font-semibold text-gray-800 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
            />
            <span className="text-[10px]">%</span>
            {parseRateToDecimal(growthRatePct) != null &&
              !rateDecimalsMatch(
                parseRateToDecimal(growthRatePct)!,
                growthBaselineDecimal,
              ) && (
                <button
                  type="button"
                  onClick={onGrowthRateReset}
                  className="text-[10px] font-semibold text-amber-700 hover:underline dark:text-amber-400"
                  title="Reset to default (10%)"
                >
                  ↺
                </button>
              )}
          </div>
        </label>
        <p className="max-w-md text-[10px] text-gray-500 dark:text-gray-400">
          Future tranche prices compound from the first vest year; FX from market
          data is held flat. Make plan sends this rate when it differs from 10%.
          After Make plan, tranche tables use the workflow values.
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <p className="text-[10px] text-gray-500 dark:text-gray-400">
          {meta?.scrape_date
            ? `Market data: ${meta.scrape_date}`
            : "Load prices to compute tranche values"}
          {meta?.usd_to_inr_rate != null && (
            <span> · USD/INR {meta.usd_to_inr_rate}</span>
          )}
          {meta?.parquet_ok && meta.parquet_row_count != null && (
            <span> · {meta.parquet_row_count} tickers in cache</span>
          )}
        </p>
        <button
          type="button"
          onClick={refreshPrices}
          disabled={refreshing || loading || tickers.length === 0}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-blue-700 dark:hover:bg-blue-600"
        >
          {refreshing ? (
            <>
              <span className="inline-block w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
              Updating prices…
            </>
          ) : (
            "Refresh RSU market data"
          )}
        </button>
      </div>
      {error && (
        <p className="mb-2 rounded border border-red-100 bg-red-50 px-2 py-1 text-xs text-red-600 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-400">
          {error}
        </p>
      )}
      {loading && !refreshing && (
        <p className="mb-2 text-xs text-gray-400 dark:text-gray-500">Loading market prices…</p>
      )}
      {rsus.map((r, i) => (
        <RsuCard
          key={i}
          rsu={r}
          quote={r.ticker ? prices[r.ticker.trim().toUpperCase()] : undefined}
          growthRateDecimal={growthRateDecimal}
          planEntry={findPlanRsuEntry(
            planRsuPortfolio,
            r.ticker,
            r.company_name,
          )}
        />
      ))}
    </>
  );
}

// ── Main Dashboard ────────────────────────────────────────────────────────────
export function ClientsDashboard() {
  const [clients, setClients]         = useState<ClientListItem[]>([]);
  const [selectedId, setSelectedId]   = useState<string | null>(null);
  const [detail, setDetail]           = useState<ClientDetail | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError]             = useState<string | null>(null);
  const [activeTab, setActiveTab]     = useState<"overview" | "kids" | "spouse" | "liabilities">("overview");
  const [tabDir, setTabDir]           = useState<1 | -1>(1);
  const [chartMode, setChartMode]     = useState<(typeof CHART_MODES)[number]>("detailed");
  const [planTabs, setPlanTabs] = useState<PlanTab[]>([]);
  const [activePlanTabId, setActivePlanTabId] = useState<string | null>(null);
  const [epfRatePct, setEpfRatePct] = useState("");
  const [ppfRatePct, setPpfRatePct] = useState("");
  const [npsRatePct, setNpsRatePct] = useState("");
  const [mfRatePct, setMfRatePct] = useState("");
  const [rsuGrowthRatePct, setRsuGrowthRatePct] = useState(
    decimalToPctInput(DEFAULT_RSU_GROWTH_RATE),
  );
  const [originalRates, setOriginalRates] = useState<AppliedRates>(emptyAppliedRates());
  const [educationTargets, setEducationTargets] =
    useState<Record<string, { ug?: string; pg?: string }>>({});
  const [desiredMonthlyAnnuity, setDesiredMonthlyAnnuity] = useState("");
  const [retirementAgeInput, setRetirementAgeInput] = useState("");
  /** Corner of the client card where the plan panel renders its Make plan button. */
  const [planActionSlot, setPlanActionSlot] = useState<HTMLElement | null>(null);
  // After a plan exists, the advisor can step back to the inputs (plan review hidden) and return.
  // Once a plan exists the workspace splits into two views: the plan review and the client details.
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>("plan");
  const [sidebarCollapseSignal, setSidebarCollapseSignal] = useState(0);
  const heroRef = useRef<HTMLElement>(null);

  const activePlanTab = planTabs.find((t) => t.id === activePlanTabId) ?? null;
  const activePlanSummary = activePlanTab?.summary;
  const displayedAppliedRates: AppliedRates = activePlanTab?.appliedRates ?? originalRates;
  const planOverridesForRun = buildPlanOverridesForRun(
    {
      epf: epfRatePct,
      ppf: ppfRatePct,
      nps: npsRatePct,
      mf: mfRatePct,
      rsu: rsuGrowthRatePct,
    },
    originalRates,
    {
      desiredMonthlyAnnuity,
      retirementAge: retirementAgeInput,
    },
  );

  useEffect(() => {
    fetch("/api/airtable/clients")
      .then(r => r.json())
      .then(data => { if (data.error) throw new Error(data.error); setClients(data.clients ?? []); setLoadingList(false); })
      .catch(e => { setError(e.message); setLoadingList(false); });
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    setLoadingDetail(true);
    setDetail(null);
    setEducationTargets({});
    setDesiredMonthlyAnnuity("");
    setRetirementAgeInput("");
    setActiveTab("overview");
    setPlanTabs([]);
    setActivePlanTabId(null);
    setWorkspaceView("plan");
    fetch(`/api/airtable/clients/${selectedId}`)
      .then(r => r.json())
      .then(data => { if (data.error) throw new Error(data.error); setDetail(data); setLoadingDetail(false); })
      .catch(e => { setError(e.message); setLoadingDetail(false); });
  }, [selectedId]);

  useEffect(() => {
    if (!detail?.client_data) return;
    const ret = detail.client_data.investment_details?.retirement_investments;
    const epf = ret?.epf?.[0]?.interest_rate ?? null;
    const ppf = ret?.ppf?.[0]?.interest_rate ?? null;
    const nps = ret?.nps?.[0]?.expected_corpus_growth_rate ?? null;
    const mf = detail.client_data.investment_details?.mutual_funds?.[0]?.expected_annual_return ?? null;
    const originals: AppliedRates = {
      epf,
      ppf,
      nps,
      mfExpectedReturn: mf,
      rsuGrowth: DEFAULT_RSU_GROWTH_RATE,
    };
    setOriginalRates(originals);
    const synced = syncEditableFromApplied(originals);
    setEpfRatePct(synced.epf);
    setPpfRatePct(synced.ppf);
    setNpsRatePct(synced.nps);
    setMfRatePct(synced.mf);
    setRsuGrowthRatePct(synced.rsu);
    const retAge = detail.client_data.client_data?.retirement_age;
    setRetirementAgeInput(retAge != null ? String(retAge) : "");
  }, [detail?.record_id]);

  /** On tab switch, reset editable cells to that tab's frozen appliedRates (not live edits). */
  useEffect(() => {
    if (!activePlanTab) return;
    const synced = syncEditableFromApplied(activePlanTab.appliedRates);
    setEpfRatePct(synced.epf);
    setPpfRatePct(synced.ppf);
    setNpsRatePct(synced.nps);
    setMfRatePct(synced.mf);
    setRsuGrowthRatePct(synced.rsu);
    setEducationTargets(activePlanTab.inputSnapshot.educationTargets);
    setDesiredMonthlyAnnuity(activePlanTab.inputSnapshot.desiredMonthlyAnnuity);
    setRetirementAgeInput(activePlanTab.inputSnapshot.retirementAge);
  }, [activePlanTabId, activePlanTab]);

  const handlePlanComplete = (payload: {
    overrides: PlanOverrides | null;
    appliedRates: AppliedRates;
    inputSnapshot: PlanInputSnapshot;
    summary: PlanSummary;
    workflowState?: Record<string, unknown>;
    label?: string;
  }) => {
    // The id is made once, outside the state updater: React may run an updater twice
    // (Strict Mode), and a second id would leave the active tab pointing at nothing.
    const id = `plan-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setPlanTabs((prev) => [
      ...prev,
      {
        id,
        label: payload.label ?? nextPlanTabLabel(prev.length),
        overrides: payload.overrides,
        appliedRates: payload.appliedRates,
        inputSnapshot: payload.inputSnapshot,
        summary: payload.summary,
        workflowState: payload.workflowState,
      },
    ]);
    setActivePlanTabId(id);
    setWorkspaceView("plan");
    // Give the plan the full width and bring its top into view.
    setSidebarCollapseSignal((n) => n + 1);
    requestAnimationFrame(() => {
      const hero = heroRef.current;
      if (hero && hero.getBoundingClientRect().top < 0) {
        window.scrollTo({ top: Math.max(0, hero.getBoundingClientRect().top + window.scrollY - 88), behavior: "smooth" });
      }
    });
  };

  const hasPlan = planTabs.length > 0;
  const showDetails = !hasPlan || workspaceView === "details";
  const selectWorkspaceView = (view: WorkspaceView) => {
    if (view === workspaceView) return;
    setWorkspaceView(view);
    // Only scroll if the view switcher has gone above the sticky header (64px).
    const hero = heroRef.current;
    if (hero && hero.getBoundingClientRect().top < 72) {
      window.scrollTo({ top: Math.max(0, hero.getBoundingClientRect().top + window.scrollY - 88) });
    }
  };

  useCopilotReadable({ description: "List of financial planning clients", value: clients });
  useCopilotReadable({ description: "Selected client full financial data", value: detail ?? "No client selected" });
  useCopilotReadable({
    description:
      "LangGraph financial plan output for the selected client (from Make plan). Includes goal allocations with funding sources, risk appetite, liquidity, spending behavior, prioritized goals, and retirement scheme breakdown. Not available until the user runs Make plan.",
    value: activePlanSummary
      ? {
          record_id: selectedId,
          generated: true,
          active_tab: activePlanTab?.label ?? null,
          plan_summary: activePlanSummary,
        }
      : {
          record_id: selectedId,
          generated: false,
          message:
            "No financial plan has been generated for this client yet. Ask the user to click Make plan first, or answer from input data only.",
        },
  });

  useCopilotAction({
    name: "getCurrentDate",
    available: "disabled",
    description:
      "Returns today's date (ISO) and calendar year for age, retirement, and time-to-goal calculations.",
    parameters: [],
    render: ({ status }) => <CurrentDateTool status={status} />,
  });

  useCopilotAction({
    name: "searchInternet",
    available: "disabled",
    description: "Searches the internet for information.",
    parameters: [
      {
        name: "query",
        type: "string",
        description: "The query to search the internet for.",
        required: true,
      },
    ],
    render: ({ args, status }) => (
      <SearchResults query={args.query || "No query provided"} status={status} />
    ),
  });

  // ── Derived data ───────────────────────────────────────────────────────────
  const cd   = detail?.client_data?.client_data;
  const inv  = detail?.client_data?.investment_details;
  const fs   = inv?.financial_summary?.[0];
  const ret  = inv?.retirement_investments;

  const epfVal  = (ret?.epf  ?? []).reduce((s, x) => s + x.current_value, 0);
  const ppfVal  = (ret?.ppf  ?? []).reduce((s, x) => s + x.current_value, 0);
  const npsVal  = (ret?.nps  ?? []).reduce((s, x) => s + x.current_value, 0);
  const ulipVal = (ret?.ulip ?? []).reduce((s, x) => s + (x.current_value ?? 0), 0);
  const mfVal   = (inv?.mutual_funds ?? []).reduce((s, x) => s + x.current_value, 0);
  const eqVal   = (inv?.direct_equity ?? []).reduce((s, x) => s + x.portfolio_value, 0);
  const fdVal   = (inv?.fixed_deposits ?? []).reduce((s, x) => s + x.principal_amount, 0);
  const reVal   = (inv?.real_estate_investment ?? []).reduce(
    (s, x) => s + (x.current_market_value ?? x.current_value ?? 0),
    0,
  );
  const reitVal = (inv?.reits ?? []).reduce((s, x) => s + x.current_value, 0);
  const pmsVal  = (inv?.pms_aif ?? []).reduce((s, x) => s + x.current_value, 0);
  const bondVal = (inv?.bonds ?? []).reduce((s, x) => s + (x.invested_amount ?? 0), 0);
  const esopVested   = (inv?.esops ?? []).reduce((s, x) => s + x.vested_esops_value, 0);
  const esopUnvested = (inv?.esops ?? []).reduce((s, x) => s + x.unvested_esops_value, 0);

  const totalInvestments = epfVal + ppfVal + npsVal + ulipVal + mfVal + eqVal + fdVal + reVal + reitVal + pmsVal + bondVal + esopVested;
  const totalLiabilities = (detail?.client_data?.liabilities ?? []).reduce((s, l) => s + l.outstanding_balance, 0);
  const bankCash = fs?.bank_cash;
  const totalAssets = totalInvestments + (bankCash?.total ?? fs?.cash_at_bank ?? 0);
  const netWorth = totalAssets - totalLiabilities;

  const salary     = fs?.monthly_salary ?? 0;
  const otherInc   = fs?.["other_income(rental/interest/other)"] ?? 0;
  const expenses   = fs?.monthly_expenses_excl_emis ?? 0;
  const vacation   = (fs?.annual_vacation_expenses ?? 0) / 12;
  const misc       = fs?.miscellaneous_kids_education_expenses_monthly ?? 0;
  const emis = (detail?.client_data?.liabilities ?? []).reduce((sum, loan) => sum + (loan.emi_amount ?? 0), 0);
  const existingSips = (inv?.mutual_funds ?? []).reduce((sum, fund) => sum + (fund.sip_amount ?? 0), 0);
  const surplus = salary + otherInc - expenses - vacation - misc - emis - existingSips;
  const totalIncome = salary + otherInc;
  const savingsRate = totalIncome > 0 ? ((surplus + existingSips) / totalIncome * 100) : 0;

  // ── Chart slices ───────────────────────────────────────────────────────────
  const detailedSlices = [
    { label: "EPF",             value: epfVal,       color: "#046696" },
    { label: "PPF",             value: ppfVal,       color: "#0a8ac4" },
    { label: "NPS",             value: npsVal,       color: "#3aaddc" },
    { label: "ULIP",            value: ulipVal,      color: "#9fd5ee" },
    { label: "Mutual Funds",    value: mfVal,        color: "#1f7836" },
    { label: "Direct Equity",   value: eqVal,        color: "#3d932b" },
    { label: "Fixed Deposits",  value: fdVal,        color: "#3034a0" },
    { label: "Real Estate",     value: reVal,        color: "#4a4fbb" },
    { label: "REITs",           value: reitVal,      color: "#75cf51" },
    { label: "PMS / AIF",       value: pmsVal,       color: "#b5e39d" },
    { label: "Bonds",           value: bondVal,      color: "#9da3e2" },
    { label: "ESOPs (Vested)",  value: esopVested,   color: "#7b7a7f" },
    { label: "ESOPs (Unvested)",value: esopUnvested, color: "#c9c4c9" },
  ].filter(s => s.value > 0);

  const liquidSlices = [
    { label: "Liquid (MF + Equity + REITs)", value: mfVal + eqVal + reitVal, color: "#1f7836" },
    { label: "Fixed (RE + Bonds + PMS + FD + ESOPs)", value: reVal + bondVal + pmsVal + fdVal + esopVested, color: "#4a4fbb" },
    { label: "Retirement (EPF + PPF + NPS + ULIP)", value: epfVal + ppfVal + npsVal + ulipVal, color: "#0a8ac4" },
    { label: "ESOPs (Unvested)", value: esopUnvested, color: "#c9c4c9" },
  ].filter(s => s.value > 0);

  const chartSlices = chartMode === "detailed" ? detailedSlices : liquidSlices;

  // ── Goals & liabilities shorthand ─────────────────────────────────────────
  const goals      = detail?.client_data?.financial_goals ?? [];
  const liabilities = detail?.client_data?.liabilities ?? [];
  // Retirement is always a goal in the plan (the workflow adds it), so list it even when Airtable has no row for it.
  const retirementGoalRow = (() => {
    if (goals.some((g) => String(g.goal_name ?? "").trim().toLowerCase() === "retirement")) return null;
    const dob = cd?.date_of_birth ? new Date(cd.date_of_birth) : null;
    const retAge = Number(retirementAgeInput || cd?.retirement_age);
    const year = dob && !Number.isNaN(dob.getTime()) && retAge > 0 ? dob.getFullYear() + retAge : null;
    const planCorpus = activePlanSummary?.sorted_goals_preview?.find(
      (g) => String(g.goal_name ?? "").trim().toLowerCase() === "retirement",
    )?.corpus_needed;
    return {
      Goal: "Retirement",
      "Capital Required": planCorpus != null ? `${inr(planCorpus)} (plan corpus)` : "Calculated in plan",
      "Target Year": year != null ? String(year) : "—",
    };
  })();
  const liabilitiesToShow = liabilities.filter((item) => {
    const type = String(item.type ?? "").toLowerCase();
    const name = String((item as { name?: string }).name ?? "").toLowerCase();
    return !type.includes("marriage") && !name.includes("marriage");
  });
  const eduPlans   = detail?.client_data?.education_planning ?? [];
  const lifeIns    = detail?.client_data?.life_insurance ?? [];
  const medIns     = detail?.client_data?.medical_insurance ?? [];
  const kids       = cd?.children ?? [];

  const spouseData = useMemo(() => spouseFromClientData(cd ?? {}), [cd]);

  const handleSpouseSaved = (clientData: Record<string, unknown>) => {
    setDetail((prev) =>
      prev
        ? {
            ...prev,
            client_data: clientData as ClientDetail["client_data"],
          }
        : prev,
    );
  };

  const handleEducationSaved = handleSpouseSaved;

  const marriageGoals: MarriageGoalRow[] = (() => {
    const preview = (activePlanSummary?.marriage_goals_preview ?? []) as MarriageGoalRow[];
    if (preview.length) return preview;
    return (goals ?? [])
      .filter(g => /marriage|wedding/i.test(g.goal_name))
      .map(g => ({
        goal_name: g.goal_name,
        child_name: g.goal_name.replace(/\s+Marriage$/i, "").trim() || g.goal_name,
        target_year: g.target_year,
        current_cost: g.capital_required_today,
        future_cost: null,
        status: "not_funded",
      }));
  })();

  const handleEduTargetChange = (childName: string, side: "ug" | "pg", value: string) =>
    setEducationTargets((prev) => ({
      ...prev,
      [childName]: { ...prev[childName], [side]: value },
    }));

  const educationBlocks = buildEducationPlanningBlocks(eduPlans, kids, {
    targetsPreview: (activePlanSummary?.education_targets_preview ?? []) as Array<
      EducationTargetYears & { child_name?: string }
    >,
    planningPreview: (activePlanSummary?.education_planning_preview ?? []) as EducationPlanningPreviewRow[],
  });

  const realEstateProperties: RealEstateProperty[] =
    ((activePlanSummary?.real_estate_preview as RealEstateProperty[] | undefined)?.length
      ? (activePlanSummary!.real_estate_preview as RealEstateProperty[])
      : inv?.real_estate_investment) ?? [];

  const requiredPlanFields = deriveRequiredPlanFields(detail, educationBlocks);
  const currentInputSnapshot: PlanInputSnapshot = buildPlanInputSnapshot({
    rates: {
      epf: epfRatePct,
      ppf: ppfRatePct,
      nps: npsRatePct,
      mf: mfRatePct,
      rsu: rsuGrowthRatePct,
    },
    educationTargets,
    desiredMonthlyAnnuity,
    retirementAge: retirementAgeInput,
  });
  const activeTabSnapshot = activePlanTab?.inputSnapshot ?? null;
  const planInputValidation = validatePlanInputsComplete(
    currentInputSnapshot,
    requiredPlanFields,
  );
  const makePlanBlockReason =
    !planInputValidation.ok
      ? `Fill all plan inputs before generating the plan: ${planInputValidation.missing.join(", ")}.`
      : planTabs.length > 0 &&
          activeTabSnapshot &&
          !planInputsChanged(
            currentInputSnapshot,
            activeTabSnapshot,
            requiredPlanFields,
          )
        ? "Change at least one input to create a new plan version."
        : null;

  const detailTabs = (
    ["overview", "kids", "spouse", "liabilities"] as const
  );

  const tabLabel = (tab: (typeof detailTabs)[number]) => {
    if (tab === "overview") return "Overview";
    if (tab === "kids") return "Kid's Details";
    if (tab === "spouse") return "Spouse Details";
    return "Liabilities & Goals";
  };


  const TAB = "group inline-flex items-center gap-2.5 rounded-xl py-1.5 pl-1.5 pr-4 text-sm font-semibold cursor-pointer";
  const selectTab = (tab: (typeof detailTabs)[number]) => {
    setTabDir(detailTabs.indexOf(tab) >= detailTabs.indexOf(activeTab) ? 1 : -1);
    setActiveTab(tab);
  };
  const TAB_ICON: Record<(typeof detailTabs)[number], [typeof SquaresFour, Tone]> = {
    overview: [SquaresFour, "blue"],
    kids: [Baby, "green"],
    spouse: [HandHeart, "navy"],
    liabilities: [Flag, "green"],
  };
  const clientAge = ageFromDob(cd?.date_of_birth);
  const PLAN_INPUT = "figure rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-heading shadow-[inset_0_1px_1px_rgba(11,14,30,0.04)] transition placeholder:text-muted-foreground/70 focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-500/10";
  const liabilityShare = totalInvestments > 0 ? Math.min(100, (totalLiabilities / totalInvestments) * 100) : 0;

  return (
    <div className="relative flex w-full gap-4">
      <DashboardSidebar
        clients={clients}
        selectedId={selectedId}
        onSelect={setSelectedId}
        loadingList={loadingList}
        error={error}
        collapseSignal={sidebarCollapseSignal}
      />

      {/* ── Main area ── */}
      <div className="min-w-0 flex-1">
        {!selectedId && (
          <section className="relative flex min-h-[460px] flex-col justify-center overflow-hidden rounded-2xl border border-border bg-surface px-8 py-14 shadow-elevation-sm sm:px-14">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/armstrong-mark.svg" alt="" aria-hidden className="pointer-events-none absolute -bottom-16 -right-10 h-[380px] w-[380px] opacity-[0.07] dark:opacity-[0.09]" />
            <Eyebrow className="text-blue-700 dark:text-blue-300">Investor workspace</Eyebrow>
            <h2 className="mt-3 max-w-xl font-display text-[2.4rem] font-semibold leading-[1.12] tracking-[-0.025em] text-heading">
              Select a client to open their financial picture.
            </h2>
            <p className="mt-4 max-w-lg text-[0.95rem] leading-relaxed text-muted-foreground">
              Review holdings, cash flow and goals in one place, then generate a complete plan and a client-ready deck.
            </p>
            <IntakeStartCards />
            {clients.length > 0 && (
              <p className="mt-8 flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <Briefcase className="h-3.5 w-3.5" />
                {clients.length} clients in your book
              </p>
            )}
          </section>
        )}
        {selectedId && loadingDetail && (
          <div className="flex h-[460px] flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-surface shadow-elevation-sm">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-blue-100 border-t-blue-700 dark:border-blue-950 dark:border-t-blue-400" />
            <p className="text-sm text-muted-foreground">Loading client…</p>
          </div>
        )}

        {detail && !loadingDetail && (
          <div className="flex flex-col gap-5">
            <section ref={heroRef} className="relative overflow-hidden rounded-2xl border border-border bg-surface px-6 py-5 shadow-elevation-sm">
              <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-2/3 bg-[radial-gradient(60%_120%_at_100%_0%,rgba(10,138,196,0.10),transparent_70%)] dark:bg-[radial-gradient(60%_120%_at_100%_0%,rgba(58,173,220,0.12),transparent_70%)]" />
              <div className="relative flex flex-wrap items-center gap-5">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-navy-900 via-blue-800 to-blue-600 text-lg font-semibold tracking-wide text-white shadow-elevation-md" aria-hidden>
                  {initialsOf(cd?.name)}
                </div>
                <div className="min-w-0 flex-1">
                  <Eyebrow>Client</Eyebrow>
                  <p className="mt-0.5 truncate font-display text-[1.9rem] font-semibold leading-tight tracking-[-0.025em] text-heading">
                    {cd?.name ?? "—"}
                  </p>
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
                    {[
                      clientAge != null ? `Age ${clientAge}` : null,
                      cd?.organization_name || null,
                      cd?.retirement_age ? `Retires at ${cd.retirement_age}` : null,
                    ].filter(Boolean).map((t, i) => (
                      <span key={i} className="inline-flex items-center gap-2">
                        {i > 0 && <span className="h-1 w-1 rounded-full bg-border" aria-hidden />}
                        {t}
                      </span>
                    ))}
                  </p>
                </div>
                <div className="ml-auto flex shrink-0 items-center gap-2.5">
                  <a
                    href={`/intake?client=${encodeURIComponent(detail.record_id)}`}
                    title="Open the client's details in the intake form"
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-sm font-semibold text-body transition-colors hover:bg-canvas hover:text-heading"
                  >
                    <ClipboardText size={16} weight="duotone" aria-hidden />
                    Intake form
                  </a>
                  <div ref={setPlanActionSlot} className="flex items-center" />
                </div>
              </div>
              {hasPlan && (
                <div className="relative -mx-6 -mb-5 mt-5 border-t border-border bg-canvas/60 px-4 py-3">
                  <SlidingTabs
                    tabs={WORKSPACE_VIEWS}
                    active={workspaceView}
                    onChange={selectWorkspaceView}
                    className="flex flex-wrap gap-1.5"
                    tabClassName={TAB}
                    renderTab={(view, active) => {
                      const [ViewIcon, tone, label] = WORKSPACE_VIEW_META[view];
                      return (
                        <>
                          <IconTile icon={ViewIcon} tone={active ? tone : "muted"} size="sm" />
                          {label}
                        </>
                      );
                    }}
                  />
                </div>
              )}
            </section>

            <FinancialPlanPanel
              recordId={selectedId}
              disabled={loadingDetail}
              planOverrides={planOverridesForRun}
              originalRates={originalRates}
              planTabs={planTabs}
              activeTabId={activePlanTabId}
              onActiveTabChange={setActivePlanTabId}
              onPlanComplete={handlePlanComplete}
              educationBlocks={educationBlocks}
              educationTargets={educationTargets}
              desiredMonthlyAnnuity={desiredMonthlyAnnuity}
              onDesiredMonthlyAnnuityChange={setDesiredMonthlyAnnuity}
              retirementAge={retirementAgeInput}
              onRetirementAgeChange={setRetirementAgeInput}
              makePlanBlockReason={makePlanBlockReason}
              currentInputSnapshot={currentInputSnapshot}
              actionSlot={planActionSlot}
              reviewHidden={hasPlan && workspaceView === "details"}
              clientName={cd?.name}
              onEditDetails={() => {
                selectWorkspaceView("details");
                selectTab("overview");
              }}
            />

            {/* ── Client details view: hidden (not unmounted) while the plan view is open ── */}
            <div
              className={cn("tab-panel-enter flex flex-col gap-5", !showDetails && "hidden")}
              style={{ "--tab-shift": "14px" } as CSSProperties}
            >
            {/* ── Net Worth + Portfolio row ── */}
            <div className="flex flex-col gap-5 xl:flex-row xl:items-stretch">

              {/* Net worth & cash flow */}
              <section className="min-w-0 flex-1 rounded-2xl border border-border bg-surface p-6 shadow-elevation-sm">
                <div className="flex flex-wrap items-end justify-between gap-6">
                  <div>
                    <Eyebrow>Net worth</Eyebrow>
                    <p className={cn("figure-display mt-2 text-[2.25rem] font-medium! leading-none", netWorth >= 0 ? "text-navy-900 dark:text-white" : "text-red-600 dark:text-red-400")}>
                      {inr(netWorth)}
                    </p>
                  </div>
                  <div className="flex gap-8">
                    <div>
                      <p className="text-xs font-medium text-muted-foreground">Total assets</p>
                      <p className="figure mt-1 text-lg font-semibold text-heading">{inr(totalAssets)}</p>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-muted-foreground">Total investments</p>
                      <p className="figure mt-1 text-lg font-semibold text-heading">{inr(totalInvestments)}</p>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-muted-foreground">Total liabilities</p>
                      <p className="figure mt-1 text-lg font-semibold text-red-600 dark:text-red-400">{inr(totalLiabilities)}</p>
                    </div>
                  </div>
                </div>
                <div className="mt-5 flex h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <div className="h-full bg-gradient-to-r from-blue-700 via-blue-500 to-green-500" style={{ width: `${100 - liabilityShare}%` }} />
                  <div className="h-full bg-red-400/80 dark:bg-red-500/70" style={{ width: `${liabilityShare}%` }} />
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Liabilities are <span className="figure font-semibold text-body">{liabilityShare.toFixed(1)}%</span> of investments
                </p>

                <Eyebrow className="mb-3 mt-7">Monthly cash flow</Eyebrow>
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <Metric label="Monthly salary" value={inr(salary)} />
                  <Metric label="Other income" value={inr(otherInc)} />
                  <Metric label="Monthly expenses" value={inr(expenses)} tone="negative" />
                  <Metric label="Monthly surplus" value={inr(surplus)} tone={surplus >= 0 ? "positive" : "negative"} />
                </div>

                <Eyebrow className="mb-3 mt-6">Savings &amp; reserves</Eyebrow>
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <Metric
                    label="Savings rate"
                    value={`${savingsRate.toFixed(1)}%`}
                    tone={savingsRate >= 20 ? "positive" : savingsRate >= 10 ? "warning" : "negative"}
                  >
                    <div className="mt-2 h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                      <div
                        className={cn("h-full rounded-full", savingsRate >= 20 ? "bg-green-500" : savingsRate >= 10 ? "bg-amber-500" : "bg-red-500")}
                        style={{ width: `${Math.max(0, Math.min(100, savingsRate))}%` }}
                      />
                    </div>
                  </Metric>
                  <Metric label="Cash at bank" value={cashAmount(fs?.cash_at_bank)} />
                  <Metric label="Investable cash" value={cashAmount(bankCash?.investable ?? fs?.lump_sum_available)} />
                  <Metric label="Emergency fund" value={cashAmount(fs?.emergency_fund_maintained)} />
                  <Metric label="Annual vacation" value={inr(fs?.annual_vacation_expenses)} />
                </div>
                {(detail?.client_data?.goal_warnings?.length || bankCash?.errors.length || bankCash?.warnings.length) ? (
                  <div className="mt-4 space-y-1.5">
                    {detail?.client_data?.goal_warnings?.map(message => (
                      <p key={message} role="alert" className="text-xs text-amber-800 dark:text-amber-200">{message}</p>
                    ))}
                    {bankCash?.errors.map(message => <p key={message} role="alert" className="text-xs text-red-700 dark:text-red-300">{message}</p>)}
                    {bankCash?.warnings.map(message => <p key={message} className="text-xs text-amber-800 dark:text-amber-200">{message}</p>)}
                  </div>
                ) : null}
              </section>

              {/* Portfolio chart */}
              <section className="flex w-full shrink-0 flex-col rounded-2xl border border-border bg-surface p-6 shadow-elevation-sm xl:w-80">
                <Eyebrow>Portfolio allocation</Eyebrow>
                <SlidingTabs
                  tabs={CHART_MODES}
                  active={chartMode}
                  onChange={setChartMode}
                  className="mb-6 mt-4 grid grid-cols-2 rounded-lg bg-muted p-1 text-xs font-semibold"
                  tabClassName="rounded-md px-3 py-1.5"
                  indicatorClassName="rounded-md ring-0"
                  renderTab={(mode) => (mode === "detailed" ? "Detailed" : "Liquid & Fixed")}
                />
                <div key={chartMode} className="tab-panel-enter" style={{ "--tab-shift": `${chartMode === "liquid" ? 10 : -10}px` } as CSSProperties}>
                  <DonutChart slices={chartSlices} />
                </div>
              </section>
            </div>

            {/* ── Tabs ── */}
            <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-elevation-sm">
              <div className="border-b border-border bg-canvas/60 px-4 py-3">
                <SlidingTabs
                  tabs={detailTabs}
                  active={activeTab}
                  onChange={selectTab}
                  className="flex flex-wrap gap-1.5"
                  tabClassName={TAB}
                  renderTab={(tab, active) => {
                    const [TabIcon, tone] = TAB_ICON[tab];
                    return (
                      <>
                        <IconTile icon={TabIcon} tone={active ? tone : "muted"} size="sm" />
                        {tabLabel(tab)}
                      </>
                    );
                  }}
                />
              </div>

              <div
                key={activeTab}
                role="tabpanel"
                className="tab-panel-enter p-6"
                style={{ "--tab-shift": `${tabDir * 14}px` } as CSSProperties}
              >

                {/* ── OVERVIEW TAB ── */}
                {activeTab === "overview" && (
                  <>
                    <SectionLabel icon="👤" text="Personal Details" />
                    <KvGrid items={{
                      Name: cd?.name, "Date of Birth": cd?.date_of_birth,
                      Organization: cd?.organization_name, "Retirement Age": cd?.retirement_age,
                    }} />

                    <SectionTitle icon={SlidersHorizontal} tone="blue">Plan inputs</SectionTitle>
                    <div className="mb-4 rounded-xl border border-border bg-surface p-4">
                      <div className="flex flex-wrap items-end gap-4">
                        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                          Desired monthly annuity (₹)
                          <input
                            type="number"
                            min={0}
                            step={1000}
                            value={desiredMonthlyAnnuity}
                            onChange={(e) => setDesiredMonthlyAnnuity(e.target.value)}
                            placeholder="e.g. 50000"
                            className={cn("w-48", PLAN_INPUT)}
                          />
                        </label>
                        <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                          Retirement age
                          <input
                            type="number"
                            min={40}
                            max={80}
                            step={1}
                            value={retirementAgeInput}
                            onChange={(e) => setRetirementAgeInput(e.target.value)}
                            placeholder="e.g. 60"
                            className={cn("w-28", PLAN_INPUT)}
                          />
                        </label>
                      </div>
                      {makePlanBlockReason && (
                        <p className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                          <Info className="mt-px h-3.5 w-3.5 shrink-0" />
                          {makePlanBlockReason}
                        </p>
                      )}
                    </div>

                    <SectionLabel icon="🏦" text="Retirement Investments" />
                    <PlanChangeBanner
                      original={originalRates}
                      applied={displayedAppliedRates}
                    />
                    <DataTable rows={[
                      ...(ret?.epf ?? []).map(x => ({
                        Type: "EPF",
                        "Current Value": inr(x.current_value),
                        Contribution: `${inr(x.employee_employer_contribution_monthly)} /mo`,
                        Rate: (
                          <InlineRateCell
                            value={epfRatePct}
                            baselineDecimal={originalRates.epf}
                            onChange={setEpfRatePct}
                            onReset={() =>
                              setEpfRatePct(
                                originalRates.epf != null ? decimalToPctInput(originalRates.epf) : "",
                              )
                            }
                          />
                        ),
                      })),
                      ...(ret?.ppf ?? []).map(x => ({
                        Type: "PPF",
                        "Current Value": inr(x.current_value),
                        Contribution: `${inr(x.annual_contribution)} /yr`,
                        Rate: (
                          <InlineRateCell
                            value={ppfRatePct}
                            baselineDecimal={originalRates.ppf}
                            onChange={setPpfRatePct}
                            onReset={() =>
                              setPpfRatePct(
                                originalRates.ppf != null ? decimalToPctInput(originalRates.ppf) : "",
                              )
                            }
                          />
                        ),
                      })),
                      ...(ret?.nps ?? []).map(x => ({
                        Type: "NPS",
                        "Current Value": inr(x.current_value),
                        Contribution: `${inr(x.monthly_contribution)} /mo`,
                        "Growth Rate": (
                          <InlineRateCell
                            value={npsRatePct}
                            baselineDecimal={originalRates.nps}
                            onChange={setNpsRatePct}
                            onReset={() =>
                              setNpsRatePct(
                                originalRates.nps != null ? decimalToPctInput(originalRates.nps) : "",
                              )
                            }
                          />
                        ),
                      })),
                    ]} />

                    {(inv?.mutual_funds ?? []).length > 0 && <>
                      <SectionLabel icon="📈" text="Mutual Funds" />
                      <DataTable rows={(inv!.mutual_funds).map(m => ({
                        "Current Value": inr(m.current_value),
                        "SIP Amount": inr(m.sip_amount),
                        "Expected Return": (
                          <InlineRateCell
                            value={mfRatePct}
                            baselineDecimal={originalRates.mfExpectedReturn}
                            onChange={setMfRatePct}
                            onReset={() =>
                              setMfRatePct(
                                originalRates.mfExpectedReturn != null
                                  ? decimalToPctInput(originalRates.mfExpectedReturn)
                                  : "",
                              )
                            }
                          />
                        ),
                      }))} />
                    </>}

                    {(inv?.direct_equity ?? []).some(e => e.portfolio_value) && <>
                      <SectionLabel icon="📊" text="Direct Equity" />
                      <DataTable rows={inv!.direct_equity.filter(e => e.portfolio_value).map(e => ({ "Portfolio Value": inr(e.portfolio_value) }))} />
                    </>}

                    {realEstateProperties.some(r => (r.current_market_value ?? r.current_value ?? 0) > 0) && (
                      <>
                        <SectionLabel icon="🏠" text="Real Estate" />
                        <RealEstateTable properties={realEstateProperties} />
                      </>
                    )}

                    {reitVal > 0 && <>
                      <SectionLabel icon="🏢" text="REITs" />
                      <DataTable rows={inv!.reits.filter(r => r.current_value).map(r => ({ "Current Value": inr(r.current_value) }))} />
                    </>}

                    {pmsVal > 0 && <>
                      <SectionLabel icon="🔵" text="PMS / AIF" />
                      <DataTable rows={inv!.pms_aif.filter(p => p.current_value).map(p => ({ "Current Value": inr(p.current_value) }))} />
                    </>}

                    {(inv?.fixed_deposits ?? []).length > 0 && <>
                      <SectionLabel icon="🏧" text="Fixed Deposits" />
                      <DataTable rows={inv!.fixed_deposits.map(f => ({
                        Bank: f.name_of_bank, Principal: inr(f.principal_amount),
                        "Interest Rate": pct(f.interest_rate), "Maturity Date": f.maturity_date || "—",
                      }))} />
                    </>}

                    {(inv?.bonds ?? []).length > 0 && <>
                      <SectionLabel icon="📄" text="Bonds" />
                      <DataTable rows={inv!.bonds.map(b => ({
                        Name: b.bond_name || "—", Amount: inr(b.invested_amount),
                        "Interest Rate": pct(b.interest_rate), "Tenure (yrs)": String(b.tenure_years),
                      }))} />
                    </>}

                    {(esopVested || esopUnvested) ? <>
                      <SectionLabel icon="💻" text="ESOPs" />
                      <DataTable rows={inv!.esops.map(e => ({
                        "Vested Value": inr(e.vested_esops_value), "Unvested Value": inr(e.unvested_esops_value),
                      }))} />
                    </> : null}

                    {(inv?.rsu ?? []).length > 0 && <>
                      <SectionLabel icon="⭐" text="RSUs" />
                      <RsuSection
                        rsus={inv!.rsu}
                        growthRatePct={rsuGrowthRatePct}
                        growthBaselineDecimal={
                          originalRates.rsuGrowth ?? DEFAULT_RSU_GROWTH_RATE
                        }
                        onGrowthRateChange={setRsuGrowthRatePct}
                        onGrowthRateReset={() =>
                          setRsuGrowthRatePct(
                            decimalToPctInput(
                              originalRates.rsuGrowth ?? DEFAULT_RSU_GROWTH_RATE,
                            ),
                          )
                        }
                        planRsuPortfolio={activePlanSummary?.rsu_portfolio_preview}
                      />
                    </>}

                    {(inv?.ulips ?? []).length > 0 && <>
                      <SectionLabel icon="🛡" text="ULIPs" />
                      <DataTable rows={inv!.ulips.map(u => ({
                        "Policy Name": u.policy_name, "Annual Premium": inr(u.annual_premium),
                        "PPT (yrs)": String(u.premium_payment_term), "Term (yrs)": String(u.policy_term),
                        "Maturity Value": inr(u.maturity_value), "Linked Goal": u.linked_goal || "—",
                      }))} />
                    </>}

                    {(inv?.lic_policies ?? []).length > 0 && <>
                      <SectionLabel icon="🔒" text="LIC Policies" />
                      <DataTable rows={inv!.lic_policies.map(l => ({
                        "Policy Name": l.policy_name, "Annual Premium": inr(l.annual_premium),
                        "PPT (yrs)": String(l.premium_payment_term), "Period (yrs)": String(l.policy_period),
                        "Maturity Value": inr(l.maturity_value), "Linked Goal": l.linked_goal || "—",
                      }))} />
                    </>}

                    {lifeIns.length > 0 && <>
                      <SectionLabel icon="❤️" text="Life Insurance" />
                      <DataTable rows={lifeIns.map(l => ({ "Company": l.company_name || "—", "Coverage": inr(l.coverage_value) }))} />
                    </>}

                    {medIns.length > 0 && <>
                      <SectionLabel icon="🏥" text="Medical Insurance" />
                      <DataTable rows={medIns.map(m => ({ "Type": m.policy_type, "Company": m.company_name || "—", "Coverage": inr(m.coverage_value) }))} />
                    </>}
                  </>
                )}

                {/* ── KIDS TAB ── */}
                {activeTab === "kids" && (
                  <>
                    <SectionLabel icon="👶" text="Children" />
                    {kids.length === 0 ? <p className="text-xs italic text-gray-400 dark:text-gray-500">No children recorded.</p> : (
                      <KvGrid items={Object.fromEntries(kids.map(k => {
                        const kidAge = ageFromDob(k.child_dob);
                        return [
                          k.Gender ? `${k.child_name} (${k.Gender})` : k.child_name,
                          `DOB: ${k.child_dob || "—"}${kidAge != null ? ` · Age ${kidAge}` : ""}`,
                        ];
                      }))} />
                    )}

                    {kids.some(k => k.investments?.some(i => i.type?.toUpperCase().includes("SUKANYA"))) && <>
                      <SectionLabel icon="⭐" text="Sukanya Samriddhi Yojana (SSY)" />
                      <DataTable rows={kids.flatMap(k =>
                        (k.investments ?? [])
                          .filter(i => i.type?.toUpperCase().includes("SUKANYA"))
                          .map(i => ({
                            Child: k.child_name,
                            "Commencement Date": i.commencement_date || "—",
                            "Annual Contribution": inr(i.annual_contribution),
                            "Current Value": inr(i.current_value),
                          }))
                      )} />
                    </>}

                    {eduPlans.length > 0 && detail && <>
                      <SectionLabel icon="🎓" text="Education Planning" />
                      <EducationPlanningSection
                        recordId={detail.record_id}
                        blocks={educationBlocks}
                        targets={educationTargets}
                        onTargetChange={handleEduTargetChange}
                        onEducationSaved={handleEducationSaved}
                      />
                    </>}

                    <MarriageGoalsSection goals={marriageGoals} />
                  </>
                )}

                {/* ── SPOUSE TAB ── */}
                {activeTab === "spouse" && detail && (
                  <SpouseDetailsPanel
                    recordId={detail.record_id}
                    spouse={spouseData}
                    onSpouseSaved={handleSpouseSaved}
                  />
                )}

                {/* ── LIABILITIES TAB ── */}
                {activeTab === "liabilities" && (
                  <>
                    <SectionLabel icon="⚠️" text="Liabilities" />
                    <DataTable rows={liabilitiesToShow.length ? liabilitiesToShow.map(l => ({
                      Type: l.type, "Outstanding": inr(l.outstanding_balance),
                      "EMI / mo": inr(l.emi_amount), "Interest Rate": pct(l.interest_rate),
                    })) : []} />
                    {liabilitiesToShow.length === 0 && <p className="text-xs italic text-gray-400 dark:text-gray-500">No liabilities recorded.</p>}

                    <SectionLabel icon="🎯" text="Financial Goals" />
                    <DataTable rows={[
                      ...(retirementGoalRow ? [retirementGoalRow] : []),
                      ...goals.map(g => ({
                        Goal: g.goal_name, "Capital Required": inr(g.capital_required_today), "Target Year": String(g.target_year),
                      })),
                    ]} />
                  </>
                )}

              </div>
            </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
