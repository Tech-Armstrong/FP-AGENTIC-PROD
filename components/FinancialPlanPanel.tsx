"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import {
  ArrowsLeftRight,
  Bank,
  DownloadSimple,
  Flag,
  Money,
  PiggyBank,
  ShieldCheck,
  Sparkle,
  Check,
  CheckCircle,
  PencilSimpleLine,
  WarningCircle,
  X,
  Info,
  HandCoins,
  ListNumbers,
  type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import { SectionTitle } from "./ui/SectionHeading";
import { SlidingTabs } from "./ui/SlidingTabs";
import { BTN_PRIMARY, BTN_SECONDARY, ModalEyebrow, ModalShell } from "./ui/Modal";
import { cn } from "@/lib/utils";
import type { EducationChildBlock } from "@/lib/educationPlanningView";
import {
  nextPlanTabLabel,
  type PlanInputSnapshot,
} from "@/lib/planInputValidation";
import { SsyTrackerSection, type SsySummaryEntry } from "./SsyTrackerSection";
import { PlanDeckSections, type DeckPreview } from "./PlanDeckOverview";
import { PLAN_GROUPS } from "./DeckSlides";
import { NavSection, SectionNavigator } from "./ui/SectionNavigator";
import { GoalOrderDialog, type GoalOrderItem } from "./GoalOrderDialog";
import { PieChart } from "./generative-ui/PieChart";

type SchemeBreakdownRow = {
  type?: string;
  label?: string;
  amount?: number | null;
  fv?: number | null;
};

type FundedFromRow = Record<string, unknown> & {
  breakdown?: SchemeBreakdownRow[];
  total_fv?: number;
};

type GoalAlloc = {
  goal_name?: string;
  corpus_needed?: number;
  corpus_gap?: number;
  target_corpus?: number;
  target_year?: number;
  /** Education goals only — Domestic / International. */
  destination?: string;
  /** Education goals only — program start/end for plan card display. */
  start_year?: number | null;
  end_year?: number | null;
  filter?: { type?: string }[];
  notes?: string[];
  funded_from_preview?: FundedFromRow[];
};

export type PlanSummary = {
  client_name?: string;
  monthly_surplus?: number | null;
  cashflow_warning?: {
    deficit_months: number;
    first_deficit_month: number | null;
    peak_monthly_deficit: number;
    first_cash_shortfall_month: number | null;
    peak_cash_shortfall: number;
  } | null;
  /** Savings kept out of goals and prepayments to pay a monthly deficit until retirement. */
  deficit_reserve?: { reserved: number; needed: number } | null;
  risk_appetite?: { risk_appetite?: string; reason?: string } | Record<string, unknown>;
  liquidity_ratio?: number | null;
  liquidity_flag?: string | null;
  flexibility?: string | null;
  spending_behavior?: Record<string, unknown> | null;
  bank_cash_warnings?: string[];
  goal_warnings?: string[];
  ending_liquid_pool?: number | null;
  ending_monthly_surplus?: number | null;
  sorted_goals_preview?: {
    goal_name?: string;
    priority_rank?: number | null;
    priority_score?: number | null;
    target_year?: number;
    corpus_needed?: number;
  }[];
  /** "advisor" when the advisor set the goal order (plan 0012), else "suggested" / "preset". */
  goal_order_source?: string | null;
  goal_allocation_preview?: GoalAlloc[];
  loans_exist?: boolean;
  final_unused_monthly_surplus?: number | null;
  retirement_goal_preview?: unknown;
  ssy_summary_preview?: SsySummaryEntry[];
  term_insurance_requirement?: {
    section?: string;
    total_cover_required?: number;
    breakdown?: Record<string, number>;
    note?: string;
  } | null;
  loan_prepayment_preview?: {
    affordability?: {
      emi_ratio?: number | null;
      status?: string | null;
      notes?: string[];
    } | null;
    recommended_strategy_by_loan?: {
      type?: string | null;
      priority_score?: number | null;
      strategy?: string | null;
      treatment?: string | null;
      total_prepaid?: number | null;
      interest_saved?: number | null;
      economic_benefit?: number | null;
      new_close_date?: string | null;
      revised_emi?: number | null;
      reason?: string | null;
      rejected_strategy?: string | null;
      /** Plan 0013: balance left at retirement, paid off then from the loan-closure goal. */
      closure_at_retirement?: {
        date?: string | null;
        amount?: number | null;
        interest_saved?: number | null;
      } | null;
      payments?: {
        date?: string | null;
        amount?: number | null;
        reason?: string | null;
      }[];
    }[];
    liquidity_today?: {
      eligible_assets?: number | null;
      emergency_reserve_required?: number | null;
      additional_reserve?: number | null;
      near_term_reserve?: number | null;
      safe_capacity?: number | null;
    } | null;
    missing_inputs?: string[];
    advisor_approval_status?: string | null;
    goal_safeguard_rejection?: Record<string, unknown> | null;
  } | null;
  wealth_at_retirement_preview?: {
    retirement_year?: number | string | null;
    total_corpus?: number | null;
    rows?: {
      key?: string;
      label?: string;
      rate?: string | null;
      future_value?: number | null;
    }[];
  } | null;
  annuity_preview?: {
    model?: string;
    retirement_year?: number | string | null;
    retirement_age?: number | null;
    life_expectancy?: number | null;
    desired_monthly_annuity?: number | null;
    achievable?: boolean;
    achievable_monthly_annuity?: number | null;
    max_monthly_annuity?: number | null;
    shortfall_monthly?: number | null;
    surplus_income_monthly?: number | null;
    total_available_monthly?: number | null;
    sources?: {
      key?: string;
      label?: string;
      rate?: string | null;
      monthly_income?: number | null;
      annual_income?: number | null;
      corpus_fv?: number | null;
      remaining_base?: number | null;
      required?: boolean;
    }[];
  } | null;
  spouse_preview?: Record<string, unknown> | null;
  marriage_goals_preview?: Record<string, unknown>[] | null;
  education_targets_preview?: Record<string, unknown>[] | null;
  education_planning_preview?: Record<string, unknown>[] | null;
  real_estate_preview?: Record<string, unknown>[] | null;
  rsu_portfolio_preview?: RsuPortfolioPreviewEntry[] | null;
};

export type RsuPlanTranche = {
  year?: number | string;
  no_shares?: number;
  price_per_share_inr?: number;
  tranche_value_inr?: number;
};

export type RsuPortfolioPreviewEntry = {
  company_name?: string;
  ticker?: string;
  price_usd_today?: number;
  usd_to_inr_rate?: number;
  amount_available_today?: number;
  total_rsu_value_inr?: number;
  tranches?: RsuPlanTranche[];
  rsu_total_consumed?: number;
  rsu_remaining?: number;
};

export type PlanResponse = {
  ok?: boolean;
  /** "awaiting_goal_order": the plan is paused for the advisor's goal order (plan 0012). */
  status?: "complete" | "awaiting_goal_order";
  thread_id?: string;
  goals?: GoalOrderItem[];
  note?: string;
  summary?: PlanSummary;
  workflow_state?: Record<string, unknown>;
  detail?: string;
};

export type PlanOverrides = {
  epf_rate?: number;
  ppf_rate?: number;
  nps_rate?: number;
  mf_expected_return?: number;
  rsu_growth_rate?: number;
  desired_monthly_annuity?: number;
  retirement_age?: number;
};

/** @deprecated Use PlanOverrides — kept for existing imports */
export type RetirementRateOverrides = PlanOverrides;

/** Decimal values actually used for a plan run (POST overrides merged with originals). */
export type AppliedRates = {
  epf: number | null;
  ppf: number | null;
  nps: number | null;
  mfExpectedReturn: number | null;
  rsuGrowth: number | null;
};

export function emptyAppliedRates(): AppliedRates {
  return {
    epf: null,
    ppf: null,
    nps: null,
    mfExpectedReturn: null,
    rsuGrowth: null,
  };
}

export function resolveAppliedRates(
  original: AppliedRates,
  overrides: PlanOverrides | null,
): AppliedRates {
  if (!overrides) {
    return { ...original };
  }
  return {
    epf: overrides.epf_rate ?? original.epf,
    ppf: overrides.ppf_rate ?? original.ppf,
    nps: overrides.nps_rate ?? original.nps,
    mfExpectedReturn: overrides.mf_expected_return ?? original.mfExpectedReturn,
    rsuGrowth: overrides.rsu_growth_rate ?? original.rsuGrowth,
  };
}

export type PlanTab = {
  id: string;
  label: string;
  overrides: PlanOverrides | null;
  /** Values sent to the workflow for this tab (frozen at run kickoff). */
  appliedRates: AppliedRates;
  inputSnapshot: PlanInputSnapshot;
  summary: PlanSummary;
  /** Full LangGraph state for PPT download (ephemeral — lost on refresh). */
  workflowState?: Record<string, unknown>;
};

const STEPS = [
  "Loading client data",
  "Calculating asset allocation & ratios",
  "Prioritising financial goals",
  "Allocating surplus & lumpsum",
  "Planning loan prepayments",
  "Selecting optimal strategy",
  "Finalising plan summary",
];

function fmtInr(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return "—";
  return `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

function CashflowWarning({ summary }: { summary: PlanSummary }) {
  const projection = summary.cashflow_warning;
  const deficit = Math.round(Math.max(0, -(summary.monthly_surplus ?? 0)));
  const months = projection?.deficit_months ?? 0;
  const first = projection?.first_cash_shortfall_month;
  const reserve = summary.deficit_reserve;
  if (!deficit && !months && first == null) return null;

  return (
    <div
      role="alert"
      className="mb-5 space-y-1 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200"
    >
      <h3 className="font-semibold">
        {deficit || months ? "Cash-flow deficit" : "Projected cash shortfall"}
      </h3>
      {deficit > 0 && (
        <p>Current expenses, EMIs and existing SIPs exceed recorded income by <strong>{fmtInr(deficit)} per month</strong>.</p>
      )}
      {projection && months > 0 && (
        <p>
          The plan projects a deficit in {months} {months === 1 ? "month" : "months"} before retirement,
          starting in month {projection.first_deficit_month}. The largest monthly gap is {fmtInr(projection.peak_monthly_deficit)}.
        </p>
      )}
      {projection && first != null && (
        <p>
          With no growth on available cash, the balance falls below zero {first === 0 ? "today" : `in month ${first}`}.
          The largest projected cash shortfall is {fmtInr(projection.peak_cash_shortfall)}.
        </p>
      )}
      {reserve && (
        <p>
          {reserve.reserved > 0
            ? <><strong>{fmtInr(reserve.reserved)}</strong> of savings is kept aside to cover the deficit and is not used for goals or prepayments.</>
            : "There are no savings to cover the deficit."}
          {reserve.reserved < reserve.needed && ` Covering it until retirement needs ${fmtInr(reserve.needed)}.`}
        </p>
      )}
      <p>Review income, payment dates and available cash before committing to new SIPs or loan prepayments.</p>
    </div>
  );
}

function fmtToken(v: string | null | undefined): string {
  if (!v) return "—";
  const text = v.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function prepaymentStatusClass(status: string | null | undefined): string {
  if (status === "normal")
    return "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200";
  if (status === "caution")
    return "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200";
  return "bg-red-100 text-red-800 dark:bg-red-950/50 dark:text-red-200";
}

function fmtCorpusCaption(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n) || n <= 0) return "";
  const cr = n / 1e7;
  if (cr >= 1) return `from ₹${cr.toFixed(1)}cr corpus`;
  return `from ${fmtInr(n)} corpus`;
}

function displayFundingType(t: string): string {
  const s = String(t || "");
  if (s === "Retirement Schemes") return "Retirement Schemes";
  if (s === "rsu_funds") return "RSU";
  if (s === "SIP" || s.includes("sip")) return "SIP";
  if (s.includes("freed")) return "Freed EMI";
  if (s.includes("lump")) return "Lumpsum";
  if (s.includes("ssy")) return "SSY";
  if (s.includes("retirement") || s === "future_values_retirement_investments")
    return "Retirement";
  return s.replace(/_/g, " ") || "—";
}

function fundingBadgeClass(displayType: string): string {
  const d = displayType.toUpperCase();
  if (d.includes("SIP")) return "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200";
  if (d.includes("FREED")) return "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200";
  if (d.includes("LUMP")) return "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200";
  if (d.includes("SSY")) return "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200";
  if (d.includes("RSU")) return "bg-orange-50 text-orange-800 dark:bg-orange-950 dark:text-orange-200";
  if (d === "EPF" || d === "PPF" || d === "NPS" || d === "ULIP")
    return "bg-purple-100 text-purple-900 dark:bg-purple-950 dark:text-purple-200";
  if (d.includes("RETIREMENT")) return "bg-purple-100 text-purple-900 dark:bg-purple-950 dark:text-purple-200";
  return "bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200";
}

function RetirementSchemeBreakdown({
  totalFv,
  breakdown,
}: {
  totalFv?: number;
  breakdown: SchemeBreakdownRow[];
}) {
  return (
    <tr className="bg-violet-50/60 dark:bg-violet-950/30">
      <td colSpan={6} className="px-3.5 py-3">
        <div className="mb-2.5 flex flex-wrap items-center gap-2">
          <span
            className={cn(
              "inline-block rounded-xl px-2.5 py-0.5 text-[0.75rem] font-bold",
              fundingBadgeClass("Retirement Schemes"),
            )}
          >
            Retirement Schemes
          </span>
          <span className="text-[0.8rem] text-slate-500 dark:text-slate-400">Total future value:</span>
          <strong className="text-purple-900 dark:text-purple-300">{fmtInr(totalFv)}</strong>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {breakdown.map((s, j) => {
            const label = s.label || s.type || "Scheme";
            const schemeType = s.type || "Retirement Scheme";
            return (
              <div
                key={j}
                className="min-w-[130px] rounded-lg border border-violet-200 bg-white px-3.5 py-2.5 dark:border-violet-800 dark:bg-gray-900"
              >
                <span
                  className={cn(
                    "mb-2 inline-block rounded-lg px-2 py-0.5 text-[0.72rem] font-bold",
                    fundingBadgeClass(schemeType),
                  )}
                >
                  {label}
                </span>
                <div className="flex gap-5 text-[0.8rem]">
                  <div>
                    <div className="mb-0.5 text-[0.68rem] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Current value
                    </div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      {fmtInr(s.amount ?? undefined)}
                    </div>
                  </div>
                  <div>
                    <div className="mb-0.5 text-[0.68rem] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Future value
                    </div>
                    <div className="font-bold text-purple-900 dark:text-purple-300">
                      {fmtInr(s.fv ?? undefined)}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </td>
    </tr>
  );
}

function deriveGoalStatus(g: GoalAlloc): "funded" | "mostly_funded" | "partial_funded" | "not_funded" {
  const filters = g.filter || [];
  const types = filters.map((f) => (f.type || "").toLowerCase());
  if (types.includes("mostly_funded")) return "mostly_funded";
  if (types.includes("unfunded")) return "not_funded";
  if (types.includes("partial_funded")) return "partial_funded";
  const gap = Number(g.corpus_gap ?? 0);
  if (gap > 0) return "partial_funded";
  return "funded";
}

function isEducationGoal(goalName?: string): boolean {
  const parts = String(goalName ?? "").trim().split(/\s+/);
  return parts.length >= 2 && (parts[1] === "UG" || parts[1] === "PG");
}

function destinationBadgeClass(destination: string): string {
  if (destination.toLowerCase() === "international") {
    return "bg-violet-50 text-violet-900 dark:bg-violet-950/50 dark:text-violet-200";
  }
  return "bg-sky-50 text-sky-900 dark:bg-sky-950/50 dark:text-sky-200";
}

function ReviewSectionTitle({
  icon: Icon,
  children,
}: {
  icon: PhosphorIcon;
  children: React.ReactNode;
}) {
  return <SectionTitle icon={Icon}>{children}</SectionTitle>;
}

function KvGrid({
  items,
}: {
  items: { label: string; value: React.ReactNode }[];
}) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3">
      {items.map(({ label, value }) => (
        <div
          key={label}
          className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-700 dark:bg-slate-800/60"
        >
          <div className="mb-1 text-[0.72rem] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {label}
          </div>
          <div className="break-words text-[0.95rem] font-semibold text-slate-700 dark:text-slate-200">
            {value}
          </div>
        </div>
      ))}
    </div>
  );
}

function getRsuYearsUtilizedLabel(
  rows: FundedFromRow[] | undefined,
): string | null {
  if (!rows?.length) return null;
  const rsu = rows.find((r) => String(r.type) === "rsu_funds");
  if (!rsu) return null;
  const label = rsu.rsu_years_utilized_label as string | undefined;
  if (label?.trim()) return label.trim();
  const years = rsu.rsu_years_utilized;
  if (Array.isArray(years) && years.length > 0) {
    return years.map(String).join(", ");
  }
  return null;
}

function SsyFundingCard({ row }: { row: FundedFromRow }) {
  const amount = row.amount as number | undefined;
  const source = row.source as string | undefined;
  const childHint = source?.replace(/^SSY account of\s+/i, "").trim();

  return (
    <div className="w-fit rounded-lg border border-violet-200 bg-white px-3.5 py-2.5 dark:border-violet-800 dark:bg-gray-900">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {childHint ? (
          <span className="text-[0.8rem] font-semibold text-slate-800 dark:text-slate-200">
            {childHint}
          </span>
        ) : null}
        <span
          className={cn(
            "inline-block rounded-lg px-2 py-0.5 text-[0.72rem] font-bold",
            fundingBadgeClass("SSY"),
          )}
        >
          SSY
        </span>
      </div>
      <div className="mt-2 text-[0.8rem]">
        <div className="mb-0.5 text-[0.68rem] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
          Amount utilized
        </div>
        <div className="font-semibold text-slate-800 dark:text-slate-200">{fmtInr(amount)}</div>
      </div>
    </div>
  );
}

function FundingTableOnly({ rows }: { rows: FundedFromRow[] }) {
  if (!rows.length) return null;

  return (
    <div className="overflow-x-auto">
      <table className="min-w-full border-collapse text-[0.83rem]">
        <thead>
          <tr className="border-b-2 border-slate-200 bg-slate-100 text-left text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
            <th className="whitespace-nowrap px-2.5 py-1.5 font-semibold">Source</th>
            <th className="whitespace-nowrap px-2.5 py-1.5 font-semibold">Amount</th>
            <th className="whitespace-nowrap px-2.5 py-1.5 font-semibold">From</th>
            <th className="whitespace-nowrap px-2.5 py-1.5 font-semibold">To</th>
            <th className="whitespace-nowrap px-2.5 py-1.5 font-semibold">Rate</th>
            <th className="whitespace-nowrap px-2.5 py-1.5 font-semibold">FV</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((f, i) => {
            const rawType = String(f.type || "");
            if (rawType === "Retirement Schemes") {
              const breakdown = (f.breakdown as SchemeBreakdownRow[]) || [];
              if (breakdown.length > 0) {
                return (
                  <RetirementSchemeBreakdown
                    key={i}
                    totalFv={f.total_fv as number | undefined}
                    breakdown={breakdown}
                  />
                );
              }
              return (
                <tr key={i} className="border-b border-slate-200 bg-violet-50/40 dark:border-slate-700 dark:bg-violet-950/30">
                  <td className="px-2.5 py-1.5">
                    <span
                      className={cn(
                        "inline-block rounded-xl px-2.5 py-0.5 text-[0.75rem] font-bold",
                        fundingBadgeClass("Retirement Schemes"),
                      )}
                    >
                      Retirement Schemes
                    </span>
                  </td>
                  <td colSpan={4} className="px-2.5 py-1.5 text-slate-500 dark:text-slate-400">
                    Existing retirement investments
                  </td>
                  <td className="px-2.5 py-1.5 font-semibold text-purple-900 dark:text-purple-300">
                    {fmtInr(f.total_fv as number | undefined)}
                  </td>
                </tr>
              );
            }
            const display = displayFundingType(rawType);
            const badge = fundingBadgeClass(display);
            const monthly = f.monthly as number | undefined;
            const amountUsed = f.amount_used as number | undefined;
            const amount = f.amount as number | undefined;
            const principal = f.principal_used_today as number | undefined;
            const fv =
              (f.fv_contribution as number | undefined) ??
              (f.fv as number | undefined);
            const fromY = f.from_year as number | string | undefined;
            const toY = f.to_year as number | string | undefined;
            const rate = f.rate as string | undefined;
            const source = f.source as string | undefined;
            const isRsu = rawType === "rsu_funds";

            let amtCell: React.ReactNode = "—";
            if (rawType === "rsu_funds" && amountUsed != null)
              amtCell = fmtInr(amountUsed);
            else if (rawType === "ESOP" && amount != null)
              amtCell = fmtInr(amount);
            else if (monthly != null) amtCell = `${fmtInr(monthly)}/mo`;
            else if (amount != null) amtCell = fmtInr(amount);
            else if (principal != null) amtCell = fmtInr(principal);

            return (
              <tr key={i} className="border-b border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/50">
                <td className="whitespace-nowrap px-2.5 py-1.5 text-slate-800 dark:text-slate-200">
                  <span
                    className={cn(
                      "inline-block rounded-xl px-2.5 py-0.5 text-[0.75rem] font-bold",
                      badge,
                    )}
                  >
                    {display}
                  </span>
                  {source ? (
                    <div className="mt-1 text-[0.78rem] text-slate-500 dark:text-slate-400">
                      {source}
                    </div>
                  ) : null}
                </td>
                <td className="whitespace-nowrap px-2.5 py-1.5">{amtCell}</td>
                <td className="whitespace-nowrap px-2.5 py-1.5">
                  {isRsu ? "—" : fromY != null && fromY !== "" ? String(fromY) : "—"}
                </td>
                <td className="whitespace-nowrap px-2.5 py-1.5">
                  {isRsu ? "—" : toY != null && toY !== "" ? String(toY) : "—"}
                </td>
                <td className="whitespace-nowrap px-2.5 py-1.5">
                  {rate != null ? String(rate) : "—"}
                </td>
                <td className="whitespace-nowrap px-2.5 py-1.5">
                  {fv != null ? fmtInr(fv) : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function FundingTable({ rows }: { rows: FundedFromRow[] }) {
  if (!rows.length) {
    return (
      <span className="text-[0.8rem] text-slate-400 dark:text-slate-500">No allocation recorded</span>
    );
  }

  const ssyRows = rows.filter((r) => String(r.type || "") === "SSY");
  const tableRows = rows.filter((r) => String(r.type || "") !== "SSY");

  return (
    <div className="space-y-3">
      {tableRows.length > 0 ? <FundingTableOnly rows={tableRows} /> : null}
      {ssyRows.map((row, i) => (
        <SsyFundingCard key={i} row={row} />
      ))}
    </div>
  );
}

/** Notice at the bottom of the screen (PPT progress, plan cancelled, errors), off the plan page. */
function PlanToast({
  msg,
  detail,
  type,
  busy = false,
  onClose,
}: {
  msg: string;
  detail?: string;
  type: "info" | "success" | "error";
  /** Work in progress: shows a spinner and stays until the next message replaces it. */
  busy?: boolean;
  onClose: () => void;
}) {
  React.useEffect(() => {
    if (type === "error" || busy) return; // errors and work in progress stay
    const id = window.setTimeout(onClose, type === "success" ? 5000 : 8000);
    return () => window.clearTimeout(id);
  }, [msg, type, busy, onClose]);
  const ToneIcon = type === "success" ? CheckCircle : type === "error" ? WarningCircle : Info;
  return (
    <div className="pointer-events-none fixed inset-x-4 bottom-8 z-[90] flex justify-center">
      <div
        key={msg}
        role={type === "error" ? "alert" : "status"}
        className="chart-tip-enter pointer-events-auto flex w-full max-w-md items-center gap-3.5 rounded-2xl border border-border bg-surface py-3.5 pl-4 pr-3 shadow-[0_18px_40px_-16px_rgba(11,14,30,0.35)] dark:shadow-[0_18px_40px_-16px_rgba(0,0,0,0.7)]"
      >
        <span
          className={cn(
            "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset",
            type === "success" && "bg-green-50 text-green-600 ring-green-100 dark:bg-green-950/50 dark:text-green-300 dark:ring-green-900",
            type === "error" && "bg-red-50 text-red-600 ring-red-100 dark:bg-red-950/50 dark:text-red-300 dark:ring-red-900",
            type === "info" && "bg-blue-50 text-blue-700 ring-blue-100 dark:bg-blue-950/50 dark:text-blue-300 dark:ring-blue-900",
          )}
          aria-hidden
        >
          {busy ? (
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-blue-200 border-t-blue-700 dark:border-blue-900 dark:border-t-blue-300" />
          ) : (
            <ToneIcon size={22} weight="duotone" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[0.95rem] font-semibold leading-snug text-heading">{msg}</p>
          {detail ? <p className="mt-0.5 truncate text-[13px] leading-snug text-muted-foreground">{detail}</p> : null}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Dismiss"
          className="shrink-0 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-canvas hover:text-heading"
        >
          <X size={16} weight="bold" />
        </button>
      </div>
    </div>
  );
}

function PlanReadyDialog({
  label,
  onViewPlan,
  onEditDetails,
}: {
  label: string;
  onViewPlan: () => void;
  onEditDetails?: () => void;
}) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onViewPlan();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onViewPlan]);

  return (
    <ModalShell labelledBy="plan-ready-title" className="max-w-[460px]">
      <div className="px-7 pb-6 pt-8">
        <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-green-50 text-green-700 ring-1 ring-inset ring-green-100 dark:bg-green-950/40 dark:text-green-300 dark:ring-green-900">
          <CheckCircle size={22} weight="duotone" />
        </span>
        <div className="mt-4">
          <ModalEyebrow>Financial plan</ModalEyebrow>
        </div>
        <h2 id="plan-ready-title" className="mt-1 font-display text-lg font-semibold tracking-[-0.015em] text-heading">
          {label} is ready
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-body">
          Review the plan and download the deck. To try different numbers, edit the client details
          and make a new version; this one stays available.
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-canvas/50 px-7 py-4">
        {onEditDetails ? (
          <button type="button" onClick={onEditDetails} className={BTN_SECONDARY}>
            <PencilSimpleLine size={16} weight="duotone" />
            Edit client details
          </button>
        ) : null}
        <button type="button" onClick={onViewPlan} className={BTN_PRIMARY} autoFocus>
          View plan
        </button>
      </div>
    </ModalShell>
  );
}

function PlanWarningOverlay({
  title,
  message,
  onClose,
}: {
  title: string;
  message: string;
  onClose: () => void;
}) {
  return (
    <ModalShell labelledBy="plan-warning-title" className="max-w-[460px]">
      <div className="px-7 pb-6 pt-8">
        <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600 ring-1 ring-inset ring-amber-100 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900">
          <WarningCircle size={22} weight="duotone" />
        </span>
        <h2 id="plan-warning-title" className="mt-4 font-display text-lg font-semibold tracking-[-0.015em] text-heading">
          {title}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-body">{message}</p>
      </div>
      <div className="flex justify-end px-7 pb-6">
        <button type="button" onClick={onClose} className={BTN_PRIMARY}>
          OK
        </button>
      </div>
    </ModalShell>
  );
}

function PlanGeneratingOverlay({ activeStep }: { activeStep: number }) {
  const pct = Math.min(100, Math.round(((activeStep + 1) / STEPS.length) * 82));
  const stepNo = Math.min(activeStep + 1, STEPS.length);

  return (
    <ModalShell labelledBy="plan-overlay-title" className="max-w-[500px]">
      <div className="px-7 pb-5 pt-8">
        <div className="flex items-start gap-4">
          {/* Brand loader: the mark inside a turning palette ring. */}
          <span className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center" aria-hidden>
            <span className="absolute inset-0 rounded-full border-2 border-ink-100 dark:border-raised" />
            <span className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-blue-600 [animation-duration:1.1s] dark:border-t-blue-400" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/armstrong-mark.svg" alt="" className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <ModalEyebrow>Financial plan</ModalEyebrow>
            <h2 id="plan-overlay-title" className="mt-1 font-display text-lg font-semibold tracking-[-0.015em] text-heading">
              Generating financial plan
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">This usually takes 1–3 minutes.</p>
          </div>
        </div>

        <div className="mt-6">
          <div className="mb-2 flex items-center justify-between text-xs font-medium">
            <span className="text-muted-foreground">
              Step <span className="figure text-heading">{stepNo}</span> of {STEPS.length}
            </span>
            <span className="figure text-heading">{pct}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-ink-100 dark:bg-raised">
            <div
              className="progress-sheen relative h-full overflow-hidden rounded-full bg-blue-600 transition-[width] duration-1000 ease-out dark:bg-blue-400"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      </div>

      <ol className="px-5 pb-6">
        {STEPS.map((label, i) => {
          const done = i < activeStep;
          const active = i === activeStep;
          return (
            <li
              key={label}
              className={cn(
                "relative flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm transition-colors duration-300",
              )}
            >
              {i < STEPS.length - 1 && (
                <span
                  aria-hidden
                  className={cn(
                    "absolute left-[17px] top-[26px] h-[calc(100%-14px)] w-px",
                    done ? "bg-green-200 dark:bg-green-900" : "bg-border/70",
                  )}
                />
              )}
              <span className="relative z-[1] inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center">
                {done ? (
                  <span className="inline-flex h-[18px] w-[18px] items-center justify-center rounded-full bg-green-50 text-green-700 ring-1 ring-green-200 dark:bg-green-950/60 dark:text-green-300 dark:ring-green-900">
                    <Check size={10} weight="bold" />
                  </span>
                ) : active ? (
                  <span className="relative inline-flex h-[18px] w-[18px] items-center justify-center rounded-full bg-surface ring-1 ring-blue-300 dark:ring-blue-700">
                    <span className="absolute h-1.5 w-1.5 animate-ping rounded-full bg-blue-400/50" />
                    <span className="h-1.5 w-1.5 rounded-full bg-blue-600 dark:bg-blue-400" />
                  </span>
                ) : (
                  <span className="h-[18px] w-[18px] rounded-full bg-surface ring-1 ring-border" />
                )}
              </span>
              <span
                className={cn(
                  "flex-1",
                  done && "text-muted-foreground",
                  active && "font-medium text-heading",
                  !done && !active && "text-muted-foreground",
                )}
              >
                {label}
              </span>
            </li>
          );
        })}
      </ol>
    </ModalShell>
  );
}

export function FinancialPlanPanel({
  recordId,
  disabled,
  planOverrides,
  originalRates,
  planTabs,
  activeTabId,
  onActiveTabChange,
  onPlanComplete,
  educationBlocks,
  educationTargets,
  desiredMonthlyAnnuity,
  onDesiredMonthlyAnnuityChange,
  retirementAge,
  onRetirementAgeChange,
  makePlanBlockReason,
  currentInputSnapshot,
  actionSlot,
  reviewHidden = false,
  onEditDetails,
  clientName,
}: {
  recordId: string | null;
  disabled?: boolean;
  planOverrides?: PlanOverrides | null;
  originalRates: AppliedRates;
  planTabs: PlanTab[];
  activeTabId: string | null;
  onActiveTabChange: (id: string) => void;
  onPlanComplete: (payload: {
    overrides: PlanOverrides | null;
    appliedRates: AppliedRates;
    inputSnapshot: PlanInputSnapshot;
    summary: PlanSummary;
    workflowState?: Record<string, unknown>;
    label?: string;
  }) => void;
  educationBlocks?: EducationChildBlock[];
  educationTargets?: Record<string, { ug?: string; pg?: string }>;
  desiredMonthlyAnnuity: string;
  onDesiredMonthlyAnnuityChange: (value: string) => void;
  retirementAge: string;
  onRetirementAgeChange: (value: string) => void;
  makePlanBlockReason?: string | null;
  currentInputSnapshot: PlanInputSnapshot;
  /**
   * Where to render the Make plan button. Omitted: the panel shows its own header with the
   * plan inputs and the button. Given (an element, or null until it mounts): the button is
   * portalled there, the inputs are rendered by the caller, and the panel only appears once
   * it has a status or a plan to show.
   */
  actionSlot?: HTMLElement | null;
  /** Hide the plan review card (the advisor is editing inputs); dialogs still show. */
  reviewHidden?: boolean;
  /** Switch the workspace to the client details so the advisor can change inputs. */
  onEditDetails?: () => void;
  /** Shown in notices, e.g. "PPT downloaded for Arvind". */
  clientName?: string | null;
}) {
  const [loading, setLoading] = React.useState(false);
  const [pptLoading, setPptLoading] = React.useState(false);
  const [warningOverlay, setWarningOverlay] = React.useState<{
    title: string;
    message: string;
  } | null>(null);
  const [overlayStep, setOverlayStep] = React.useState(0);
  // A plan paused for the advisor's goal order, with what the run was started with.
  const [goalOrder, setGoalOrder] = React.useState<{
    threadId: string;
    goals: GoalOrderItem[];
    note: string | null;
    runOverrides: PlanOverrides | null;
    inputSnapshot: PlanInputSnapshot;
  } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  // Deck slides 1-5 per plan version, fetched once from the version's workflow_state.
  const [previews, setPreviews] = React.useState<
    Record<string, { data: DeckPreview | null; error: string | null; loading: boolean }>
  >({});
  // Label of a plan that just finished; shows the "plan ready" dialog.
  const [readyPlanLabel, setReadyPlanLabel] = React.useState<string | null>(null);
  const [status, setStatus] = React.useState<{
    msg: string;
    type: "info" | "success" | "error";
    detail?: string;
    busy?: boolean;
  } | null>(null);

  React.useEffect(() => {
    setError(null);
    setStatus(null);
    setReadyPlanLabel(null);
  }, [recordId]);

  React.useEffect(() => {
    if (!loading) {
      setOverlayStep(0);
      return;
    }
    const t0 = window.setTimeout(() => setOverlayStep(1), 5000);
    const t1 = window.setTimeout(() => setOverlayStep(2), 15000);
    const t2 = window.setTimeout(() => setOverlayStep(3), 28000);
    const t3 = window.setTimeout(() => setOverlayStep(4), 45000);
    const t4 = window.setTimeout(() => setOverlayStep(5), 62000);
    const t5 = window.setTimeout(() => setOverlayStep(6), 78000);
    return () => {
      clearTimeout(t0);
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      clearTimeout(t4);
      clearTimeout(t5);
    };
  }, [loading]);

  const parseAmt = (v?: string): number | null => {
    if (v == null || String(v).trim() === "") return null;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  type EducationTargetPayload = {
    name_of_kid: string;
    ug_target_amount?: number | null;
    pg_target_amount?: number | null;
  };

  const postPlanRun = async (
    overrides?: PlanOverrides | null,
    educationTargetsPayload?: EducationTargetPayload[],
  ): Promise<PlanResponse> => {
    const payload: {
      record_id: string;
      overrides?: PlanOverrides;
      education_targets?: EducationTargetPayload[];
      interactive_goal_order: boolean;
    } = {
      record_id: recordId!,
      // Pause at goal prioritization so the advisor sets the goal order (plan 0012).
      interactive_goal_order: true,
    };
    if (overrides && Object.keys(overrides).length > 0) {
      payload.overrides = overrides;
    }
    if (educationTargetsPayload?.length) {
      payload.education_targets = educationTargetsPayload;
    }
    const res = await fetch("/api/financial-plan/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as PlanResponse;
    if (!res.ok) {
      const msg =
        typeof data.detail === "string" ? data.detail : "Plan run failed";
      throw new Error(msg);
    }
    return data;
  };

  const completePlan = (
    data: PlanResponse,
    runOverrides: PlanOverrides | null,
    inputSnapshot: PlanInputSnapshot,
  ) => {
    if (data.summary) {
      const label = nextPlanTabLabel(planTabs.length);
      onPlanComplete({
        overrides: runOverrides,
        appliedRates: resolveAppliedRates(originalRates, runOverrides),
        inputSnapshot,
        summary: data.summary,
        workflowState: data.workflow_state,
        label,
      });
      setStatus(null);
      setReadyPlanLabel(label);
      return;
    }
    setStatus({ msg: "The plan finished but returned no summary.", type: "error" });
  };

  const runPlan = async (educationTargetsPayload?: EducationTargetPayload[]) => {
    if (!recordId) return;
    setLoading(true);
    setError(null);
    setGoalOrder(null);
    setStatus({ msg: "Generating financial plan…", type: "info" });
    try {
      const runOverrides =
        planOverrides && Object.keys(planOverrides).length > 0
          ? planOverrides
          : null;
      const data = await postPlanRun(runOverrides, educationTargetsPayload);
      if (data.status === "awaiting_goal_order" && data.thread_id && data.goals?.length) {
        setGoalOrder({
          threadId: data.thread_id,
          goals: data.goals,
          note: data.note || null,
          runOverrides,
          inputSnapshot: currentInputSnapshot,
        });
        setStatus({ msg: "Set the goal order to finish the plan.", type: "info" });
        return;
      }
      completePlan(data, runOverrides, currentInputSnapshot);
    } catch (e) {
      const msg = (e as Error).message;
      setError(msg);
      setStatus({ msg, type: "error" });
    } finally {
      setLoading(false);
    }
  };

  const confirmGoalOrder = async (goalKeys: string[]) => {
    const paused = goalOrder;
    if (!paused) return;
    setGoalOrder(null);
    setLoading(true);
    setError(null);
    setStatus({ msg: "Funding goals in your order…", type: "info" });
    try {
      const res = await fetch("/api/financial-plan/resume", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ thread_id: paused.threadId, goal_order: goalKeys }),
      });
      const data = (await res.json()) as PlanResponse;
      if (!res.ok) {
        throw new Error(typeof data.detail === "string" ? data.detail : "Plan run failed");
      }
      completePlan(data, paused.runOverrides, paused.inputSnapshot);
    } catch (e) {
      const msg = (e as Error).message;
      setError(msg);
      setStatus({ msg, type: "error" });
    } finally {
      setLoading(false);
    }
  };

  const cancelGoalOrder = () => {
    const paused = goalOrder;
    setGoalOrder(null);
    setStatus({ msg: "Plan cancelled — the goal order was not set.", type: "info" });
    if (paused) {
      // Frees the paused run on the server; nothing to do if it fails (it expires).
      void fetch("/api/financial-plan/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ thread_id: paused.threadId }),
      }).catch(() => undefined);
    }
  };

  const onMakePlanClick = () => {
    if (!recordId) return;
    if (makePlanBlockReason) {
      setWarningOverlay({
        title: "Make plan unavailable",
        message: makePlanBlockReason,
      });
      return;
    }
    const blocks = educationBlocks ?? [];
    const t = educationTargets ?? {};
    const education_targets = blocks.map((b) => ({
      name_of_kid: b.name,
      ug_target_amount: parseAmt(t[b.name]?.ug),
      pg_target_amount: b.hasPg ? parseAmt(t[b.name]?.pg) : null,
    }));
    runPlan(education_targets.length ? education_targets : undefined);
  };

  const activeTab = planTabs.find((tab) => tab.id === activeTabId);
  const s = activeTab?.summary;
  const activeWorkflowState = activeTab?.workflowState;
  const activePreview = activeTab ? previews[activeTab.id] : undefined;

  React.useEffect(() => {
    if (!activeTab?.workflowState || previews[activeTab.id]) return;
    const id = activeTab.id;
    setPreviews((prev) => ({ ...prev, [id]: { data: null, error: null, loading: true } }));
    fetch("/api/financial-plan/deck-preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workflow_state: activeTab.workflowState }),
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(typeof data?.detail === "string" ? data.detail : "Request failed");
        setPreviews((prev) => ({ ...prev, [id]: { data: data as DeckPreview, error: null, loading: false } }));
      })
      .catch((e: Error) => {
        setPreviews((prev) => ({ ...prev, [id]: { data: null, error: e.message, loading: false } }));
      });
  }, [activeTab, previews]);

  const forClient = clientName?.trim().replace(/^(mr|mrs|ms|dr)\.?\s+/i, "") || "this client";
  const downloadPpt = async () => {
    if (!activeWorkflowState) return;
    setPptLoading(true);
    setError(null);
    setStatus({
      msg: `Generating PPT for ${forClient}…`,
      detail: "Building the deck. This can take a minute.",
      type: "info",
      busy: true,
    });
    try {
      const res = await fetch("/api/financial-plan/ppt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workflow_state: activeWorkflowState }),
      });
      if (!res.ok) {
        let detail = "PPT generation failed";
        try {
          const err = (await res.json()) as { detail?: string };
          if (typeof err.detail === "string") detail = err.detail;
        } catch {
          /* non-JSON error body */
        }
        throw new Error(detail);
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") ?? "";
      const match = disposition.match(/filename="?([^";]+)"?/i);
      const filename = match?.[1] ?? "financial_plan.pptx";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setStatus({
        msg: `PPT downloaded for ${forClient}`,
        detail: `Saved as ${filename}`,
        type: "success",
      });
    } catch (e) {
      const msg = (e as Error).message;
      setError(msg);
      setStatus({ msg: `PPT for ${forClient} failed`, detail: msg, type: "error" });
    } finally {
      setPptLoading(false);
    }
  };

  const makePlanButton = (
    <button
      type="button"
      onClick={onMakePlanClick}
      disabled={disabled || loading || Boolean(goalOrder) || !recordId || Boolean(makePlanBlockReason)}
      title={makePlanBlockReason ?? undefined}
      className={cn(
        "group inline-flex shrink-0 items-center gap-2 rounded-xl px-6 py-3 text-sm font-semibold text-white transition-all duration-200",
        "bg-gradient-to-r from-navy-900 to-blue-700 shadow-[0_8px_20px_-8px_rgba(4,102,150,0.55)] hover:-translate-y-px hover:shadow-[0_12px_24px_-8px_rgba(4,102,150,0.6)]",
        "dark:from-blue-700 dark:to-blue-500",
        "disabled:translate-y-0 disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none",
      )}
    >
      {loading ? (
        <>
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
          Generating…
        </>
      ) : (
        <>
          <Sparkle className="h-4 w-4" />
          Make plan
        </>
      )}
    </button>
  );
  const slotted = actionSlot !== undefined;
  const closeReadyDialog = React.useCallback(() => setReadyPlanLabel(null), []);
  const closeToast = React.useCallback(() => setStatus(null), []);

  return (
    <>
      {slotted && actionSlot ? createPortal(makePlanButton, actionSlot) : null}
      {loading ? <PlanGeneratingOverlay activeStep={overlayStep} /> : null}
      {goalOrder && !loading ? (
        <GoalOrderDialog
          goals={goalOrder.goals}
          note={goalOrder.note}
          onConfirm={confirmGoalOrder}
          onCancel={cancelGoalOrder}
        />
      ) : null}
      {status && !loading && !goalOrder ? (
        <PlanToast msg={status.msg} detail={status.detail} type={status.type} busy={status.busy} onClose={closeToast} />
      ) : null}
      {readyPlanLabel && !loading ? (
        <PlanReadyDialog
          label={readyPlanLabel}
          onViewPlan={closeReadyDialog}
          onEditDetails={
            onEditDetails
              ? () => {
                  setReadyPlanLabel(null);
                  onEditDetails();
                }
              : undefined
          }
        />
      ) : null}
      {warningOverlay ? (
        <PlanWarningOverlay
          title={warningOverlay.title}
          message={warningOverlay.message}
          onClose={() => setWarningOverlay(null)}
        />
      ) : null}

      <div
        className={cn("tab-panel-enter overflow-hidden rounded-2xl border border-border bg-surface shadow-elevation-sm", slotted && "has-[>div:empty]:hidden", reviewHidden && "hidden")}
        style={{ "--tab-shift": "-14px" } as React.CSSProperties}
      >
        {!slotted && (
        <div className="relative flex flex-wrap items-end justify-between gap-5 border-b border-border px-6 py-5">
          <div aria-hidden className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-navy-900 via-blue-600 to-green-500" />
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-blue-700 dark:text-blue-300">
              Financial Plan Generator
            </p>
            <p className="mt-1 font-display text-[1.35rem] font-semibold leading-snug tracking-[-0.02em] text-heading">
              Build a goal-based plan for this client
            </p>
            <div className="mt-4 flex flex-wrap items-end gap-4">
              <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                Desired monthly annuity (₹)
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={desiredMonthlyAnnuity}
                  onChange={(e) => onDesiredMonthlyAnnuityChange(e.target.value)}
                  placeholder="e.g. 50000"
                  className="figure w-44 rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-heading shadow-[inset_0_1px_1px_rgba(11,14,30,0.04)] transition placeholder:text-muted-foreground/70 focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-500/10"
                />
              </label>
              <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                Retirement age
                <input
                  type="number"
                  min={40}
                  max={80}
                  step={1}
                  value={retirementAge}
                  onChange={(e) => onRetirementAgeChange(e.target.value)}
                  placeholder="e.g. 60"
                  className="figure w-28 rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-heading shadow-[inset_0_1px_1px_rgba(11,14,30,0.04)] transition placeholder:text-muted-foreground/70 focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-500/10"
                />
              </label>
            </div>
          </div>
          {makePlanButton}
        </div>
        )}

        <div className={cn("p-5 sm:p-6 empty:hidden", !slotted && "bg-canvas/40")}>
          {planTabs.length > 0 ? (
            <SlidingTabs
              tabs={planTabs.map((tab) => tab.id)}
              active={activeTabId ?? planTabs[0].id}
              onChange={onActiveTabChange}
              className="mb-4 inline-flex flex-wrap gap-1 rounded-xl bg-muted p-1"
              tabClassName="rounded-lg px-3.5 py-1.5 text-xs font-semibold"
              indicatorClassName="rounded-lg ring-0"
              renderTab={(id) => planTabs.find((tab) => tab.id === id)?.label}
            />
          ) : null}

          {s ? (
            <div key={activeTabId ?? "plan"} className="tab-panel-enter rounded-2xl border border-border bg-surface px-6 py-7 shadow-elevation-sm">
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] text-heading">
                  Plan review
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                {onEditDetails ? (
                  <button
                    type="button"
                    onClick={onEditDetails}
                    className="inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold text-body transition-colors hover:bg-canvas hover:text-heading"
                  >
                    <PencilSimpleLine size={16} weight="duotone" />
                    Edit client details
                  </button>
                ) : null}
                {activeWorkflowState ? (
                  <button
                    type="button"
                    onClick={() => void downloadPpt()}
                    disabled={pptLoading || loading}
                    className={cn(
                      "inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700",
                    )}
                  >
                    {pptLoading ? (
                      <>
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-400/40 border-t-slate-700 dark:border-t-slate-200" />
                        Generating PPT…
                      </>
                    ) : (
                      <>
                        <DownloadSimple className="h-4 w-4" />
                        Download PPT
                      </>
                    )}
                  </button>
                ) : null}
                </div>
              </div>

              <CashflowWarning summary={s} />

              <SectionNavigator groupOrder={PLAN_GROUPS}>
              <PlanDeckSections
                preview={activePreview?.data ?? null}
                hideEmptyLiabilities={Boolean(s.loan_prepayment_preview?.recommended_strategy_by_loan?.length)}
                ssyDetail={s.ssy_summary_preview?.length ? <SsyTrackerSection rows={s.ssy_summary_preview} /> : undefined}
                loading={activePreview?.loading ?? Boolean(activeWorkflowState)}
                error={activePreview?.error ?? null}
                onRetry={() =>
                  setPreviews((prev) => {
                    if (!activeTab) return prev;
                    const next = { ...prev };
                    delete next[activeTab.id];
                    return next;
                  })
                }
              />


              {/* Surplus & pools */}
              <NavSection id="surplus" label="Surplus & asset pools" icon={ArrowsLeftRight} group="Cashflow" order={145} mergeInto="cash-journey">
              <div className="mb-7">
                <ReviewSectionTitle icon={ArrowsLeftRight}>
                  Surplus &amp; asset pools
                </ReviewSectionTitle>
                {[...(s.goal_warnings ?? []), ...(s.bank_cash_warnings ?? [])].map(message => (
                  <p key={message} className="mb-2 text-sm text-amber-800 dark:text-amber-200">{message}</p>
                ))}
                <KvGrid
                  items={[
                    {
                      label: (s.monthly_surplus ?? 0) < 0 ? "Monthly deficit" : "Monthly surplus",
                      value: (
                        <span className={(s.monthly_surplus ?? 0) < 0
                          ? "text-red-800 dark:text-red-400"
                          : "text-emerald-800 dark:text-emerald-400"}>
                          {fmtInr(s.monthly_surplus == null ? null : Math.abs(s.monthly_surplus))}
                        </span>
                      ),
                    },
                    {
                      label: "Unused monthly surplus",
                      value: fmtInr(s.final_unused_monthly_surplus ?? undefined),
                    },
                    {
                      label: "Ending liquid pool",
                      value: fmtInr(s.ending_liquid_pool ?? undefined),
                    },
                    {
                      label: "Ending monthly surplus (alloc)",
                      value: fmtInr(s.ending_monthly_surplus ?? undefined),
                    },
                  ]}
                />
              </div>
              </NavSection>

              {s.term_insurance_requirement ? (
                <NavSection id="term" label="Term insurance" icon={ShieldCheck} group="Policies" order={185} replacedBy="policy-summary">
                <div className="mb-7">
                  <ReviewSectionTitle icon={ShieldCheck}>
                    Term insurance requirement
                  </ReviewSectionTitle>
                  <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                    <table className="w-full min-w-[320px] text-left text-sm">
                      <thead className="bg-slate-100 text-[0.72rem] font-bold uppercase tracking-wide text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        <tr>
                          <th className="px-4 py-2.5">Component</th>
                          <th className="px-4 py-2.5 text-right">Amount (₹)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(s.term_insurance_requirement.breakdown ?? {}).map(
                          ([key, val]) => (
                            <tr
                              key={key}
                              className="border-b border-slate-200 dark:border-slate-700"
                            >
                              <td className="px-4 py-2.5 capitalize text-slate-700 dark:text-slate-300">
                                {key.replace(/_/g, " ")}
                              </td>
                              <td className="px-4 py-2.5 text-right font-medium text-slate-900 dark:text-slate-100">
                                {fmtInr(Math.abs(Number(val)))}
                                {Number(val) < 0 ? " (deduction)" : ""}
                              </td>
                            </tr>
                          ),
                        )}
                        <tr className="bg-slate-50 font-semibold dark:bg-slate-800/80">
                          <td className="px-4 py-2.5 text-slate-900 dark:text-slate-100">
                            Total cover required
                          </td>
                          <td className="px-4 py-2.5 text-right text-slate-900 dark:text-slate-100">
                            {fmtInr(s.term_insurance_requirement.total_cover_required)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  {s.term_insurance_requirement.note ? (
                    <p className="mt-2.5 text-[0.82rem] leading-relaxed text-slate-600 dark:text-slate-400">
                      {s.term_insurance_requirement.note}
                    </p>
                  ) : null}
                </div>
                </NavSection>
              ) : null}

              {/* The deck preview's Liabilities sections replace this table when they load. */}
              {s.loan_prepayment_preview && !activePreview?.data?.liabilities?.loans.length ? (
                <NavSection id="loans" label="Loan prepayment" icon={Bank} group="Liabilities" order={255}>
                <div className="mb-7">
                  <ReviewSectionTitle icon={Bank}>Loan prepayment</ReviewSectionTitle>
                  <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                    <span>
                      Household EMI ratio:{" "}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {s.loan_prepayment_preview.affordability?.emi_ratio != null
                          ? `${(s.loan_prepayment_preview.affordability.emi_ratio * 100).toFixed(1)}%`
                          : "—"}
                      </strong>
                    </span>
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-0.5 text-[0.72rem] font-semibold uppercase tracking-wide",
                        prepaymentStatusClass(s.loan_prepayment_preview.affordability?.status),
                      )}
                    >
                      {fmtToken(s.loan_prepayment_preview.affordability?.status)}
                    </span>
                  </div>
                  <KvGrid
                    items={[
                      {
                        label: "Eligible liquid assets",
                        value: fmtInr(s.loan_prepayment_preview.liquidity_today?.eligible_assets),
                      },
                      {
                        label: "Emergency reserve required",
                        value: fmtInr(
                          s.loan_prepayment_preview.liquidity_today?.emergency_reserve_required,
                        ),
                      },
                      {
                        label: "Reserve shortfall held back",
                        value: fmtInr(s.loan_prepayment_preview.liquidity_today?.additional_reserve),
                      },
                      {
                        label: "Near-term goal reserve",
                        value: fmtInr(s.loan_prepayment_preview.liquidity_today?.near_term_reserve),
                      },
                      {
                        label: "Safe capacity today",
                        value: fmtInr(s.loan_prepayment_preview.liquidity_today?.safe_capacity),
                      },
                    ]}
                  />
                  {(s.loan_prepayment_preview.recommended_strategy_by_loan?.length ?? 0) > 0 ? (
                    <div className="mt-3.5 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                      <table className="w-full min-w-[760px] text-left text-sm">
                        <thead className="bg-slate-100 text-[0.72rem] font-bold uppercase tracking-wide text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          <tr>
                            <th className="px-4 py-2.5">Loan</th>
                            <th className="px-4 py-2.5 text-right">Score</th>
                            <th className="px-4 py-2.5">Strategy</th>
                            <th className="px-4 py-2.5 text-right">Prepaid</th>
                            <th className="px-4 py-2.5 text-right">Interest saved</th>
                            <th className="px-4 py-2.5">New close</th>
                            <th className="px-4 py-2.5 text-right">Revised EMI</th>
                            <th className="px-4 py-2.5">Reason</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(s.loan_prepayment_preview.recommended_strategy_by_loan ?? []).map(
                            (l, i) => (
                              <tr
                                key={`${l.type ?? "loan"}-${i}`}
                                className="border-b border-slate-200 align-top dark:border-slate-700"
                              >
                                <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-slate-100">
                                  {l.type ?? "—"}
                                </td>
                                <td className="px-4 py-2.5 text-right text-slate-700 dark:text-slate-300">
                                  {l.priority_score != null ? l.priority_score : "—"}
                                </td>
                                <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">
                                  {fmtToken(l.strategy)}
                                  {l.treatment ? (
                                    <span className="block text-[0.75rem] text-slate-500 dark:text-slate-400">
                                      {fmtToken(l.treatment)}
                                    </span>
                                  ) : null}
                                </td>
                                <td className="px-4 py-2.5 text-right text-slate-700 dark:text-slate-300">
                                  {l.total_prepaid ? fmtInr(l.total_prepaid) : "Nil"}
                                  {(l.payments?.length ?? 0) > 0 ? (
                                    <span className="block text-[0.75rem] text-slate-500 dark:text-slate-400">
                                      {l.payments?.length === 1
                                        ? `on ${l.payments[0].date ?? "—"}`
                                        : `first ${fmtInr(l.payments?.[0]?.amount)} on ${l.payments?.[0]?.date ?? "—"}`}
                                    </span>
                                  ) : null}
                                  {l.closure_at_retirement?.amount ? (
                                    <span className="block text-[0.75rem] text-slate-500 dark:text-slate-400">
                                      {`${fmtInr(l.closure_at_retirement.amount)} at retirement (${l.closure_at_retirement.date ?? "—"})`}
                                    </span>
                                  ) : null}
                                </td>
                                <td className="px-4 py-2.5 text-right text-slate-700 dark:text-slate-300">
                                  {l.interest_saved ? fmtInr(l.interest_saved) : "Nil"}
                                </td>
                                <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300">
                                  {l.closure_at_retirement?.amount && !l.total_prepaid
                                    ? l.closure_at_retirement.date ?? "—"
                                    : l.new_close_date ?? "—"}
                                </td>
                                <td className="px-4 py-2.5 text-right text-slate-700 dark:text-slate-300">
                                  {fmtInr(l.revised_emi)}
                                </td>
                                <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">
                                  {fmtToken(l.reason)}
                                </td>
                              </tr>
                            ),
                          )}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                  {s.loan_prepayment_preview.goal_safeguard_rejection ? (
                    <p className="mt-2.5 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[0.82rem] leading-relaxed text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                      Prepayment was not recommended because it would reduce goal funding.
                    </p>
                  ) : null}
                  <p className="mt-2.5 text-[0.78rem] leading-relaxed text-slate-500 dark:text-slate-400">
                    {(s.loan_prepayment_preview.missing_inputs?.length ?? 0) > 0
                      ? `Inputs not captured (defaults used): ${(s.loan_prepayment_preview.missing_inputs ?? []).join("; ")}. `
                      : ""}
                    Pending advisor approval.
                  </p>
                </div>
                </NavSection>
              ) : null}

              {s.wealth_at_retirement_preview &&
              (s.wealth_at_retirement_preview.rows?.length ?? 0) > 0 ? (
                <NavSection id="wealth" label="Wealth at retirement" icon={PiggyBank} group="Goals" order={405} mergeInto="goal-retirement">
                <div className="mb-7">
                  <ReviewSectionTitle icon={PiggyBank}>
                    Wealth at retirement
                    {s.wealth_at_retirement_preview.retirement_year
                      ? ` (${s.wealth_at_retirement_preview.retirement_year})`
                      : ""}
                  </ReviewSectionTitle>
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {/* Left half: donut chart */}
                    <div className="min-w-0">
                      <PieChart
                        data={(s.wealth_at_retirement_preview.rows ?? [])
                          .filter((r) => Number(r.future_value) > 0)
                          .map((r) => ({
                            label: r.label || r.key || "—",
                            value: Number(r.future_value ?? 0),
                          }))}
                      />
                    </div>
                    {/* Right half: asset / corpus table */}
                    <div className="min-w-0 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                      <table className="w-full min-w-[260px] border-collapse text-left text-[0.83rem]">
                        <thead className="bg-slate-100 text-[0.72rem] font-bold uppercase tracking-wide text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          <tr>
                            <th className="px-3.5 py-2.5">Asset</th>
                            <th className="px-3.5 py-2.5 text-right">Corpus created</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(s.wealth_at_retirement_preview.rows ?? []).map((r, i) => (
                            <tr
                              key={r.key ?? i}
                              className="border-b border-slate-200 dark:border-slate-700"
                            >
                              <td className="px-3.5 py-2.5 text-slate-700 dark:text-slate-300">
                                {r.label || r.key}
                                {r.rate && r.rate !== "-" ? (
                                  <span className="ml-1.5 text-[0.72rem] text-slate-400 dark:text-slate-500">
                                    @ {r.rate}
                                  </span>
                                ) : null}
                              </td>
                              <td className="px-3.5 py-2.5 text-right font-medium text-slate-900 dark:text-slate-100">
                                {fmtInr(r.future_value)}
                              </td>
                            </tr>
                          ))}
                          <tr className="bg-slate-50 font-semibold dark:bg-slate-800/80">
                            <td className="px-3.5 py-2.5 text-slate-900 dark:text-slate-100">
                              Total corpus
                            </td>
                            <td className="px-3.5 py-2.5 text-right text-slate-900 dark:text-slate-100">
                              {fmtInr(s.wealth_at_retirement_preview.total_corpus)}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
                </NavSection>
              ) : null}

              {s.annuity_preview ? (
                <NavSection id="annuity" label="Retirement annuity" icon={Money} group="Goals" order={425} mergeInto="goal-retirement">
                <div className="mb-7">
                  <ReviewSectionTitle icon={Money}>
                    Retirement annuity
                    {s.annuity_preview.retirement_year
                      ? ` (${s.annuity_preview.retirement_year})`
                      : ""}
                  </ReviewSectionTitle>
                  <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                    <span className="text-slate-600 dark:text-slate-400">
                      Desired{" "}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {fmtInr(s.annuity_preview.desired_monthly_annuity)}
                      </strong>
                      /mo · Achievable{" "}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {fmtInr(s.annuity_preview.achievable_monthly_annuity)}
                      </strong>
                      /mo
                    </span>
                    {s.annuity_preview.achievable ? (
                      <span className="inline-block rounded-xl bg-emerald-50 px-2.5 py-0.5 text-[0.75rem] font-bold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200">
                        Achievable
                      </span>
                    ) : (
                      <span className="inline-block rounded-xl bg-amber-50 px-2.5 py-0.5 text-[0.75rem] font-bold text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                        Shortfall {fmtInr(s.annuity_preview.shortfall_monthly)}/mo
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <div className="min-w-0">
                      <PieChart
                        data={(s.annuity_preview.sources ?? [])
                          .filter((r) => Number(r.monthly_income) > 0)
                          .map((r) => ({
                            label: r.label || r.key || "—",
                            value: Number(r.monthly_income ?? 0),
                          }))}
                      />
                    </div>
                    <div className="min-w-0 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                      <table className="w-full min-w-[260px] border-collapse text-left text-[0.83rem]">
                        <thead className="bg-slate-100 text-[0.72rem] font-bold uppercase tracking-wide text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          <tr>
                            <th className="px-3.5 py-2.5">Source</th>
                            <th className="px-3.5 py-2.5 text-right">Monthly income</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(s.annuity_preview.sources ?? []).map((r, i) => (
                            <tr
                              key={r.key ?? i}
                              className={cn(
                                "border-b border-slate-200 dark:border-slate-700",
                                r.required === false &&
                                  "text-slate-400 dark:text-slate-500",
                              )}
                            >
                              <td className="px-3.5 py-2.5">
                                <span
                                  className={cn(
                                    r.required === false &&
                                      "text-slate-400 dark:text-slate-500",
                                    r.required !== false &&
                                      "text-slate-700 dark:text-slate-300",
                                  )}
                                >
                                  {r.label || r.key}
                                  {r.rate && r.rate !== "-" ? (
                                    <span className="ml-1.5 text-[0.72rem] text-slate-400 dark:text-slate-500">
                                      @ {r.rate}
                                    </span>
                                  ) : null}
                                </span>
                                {r.remaining_base != null && r.remaining_base > 0 ? (
                                  <p className="mt-0.5 text-[0.72rem] text-slate-400 dark:text-slate-500">
                                    from remaining {r.key === "esop" ? "ESOP" : "RSU"}{" "}
                                    {fmtInr(r.remaining_base)} (yield only — principal kept)
                                  </p>
                                ) : r.corpus_fv != null && r.corpus_fv > 0 ? (
                                  <p className="mt-0.5 text-[0.72rem] text-slate-400 dark:text-slate-500">
                                    from {fmtInr(r.corpus_fv)} corpus
                                  </p>
                                ) : null}
                                {r.required === false ? (
                                  <span className="ml-1.5 text-[0.68rem] font-medium uppercase tracking-wide text-slate-400">
                                    not required
                                  </span>
                                ) : null}
                              </td>
                              <td
                                className={cn(
                                  "px-3.5 py-2.5 text-right font-medium",
                                  r.required === false
                                    ? "text-slate-400 dark:text-slate-500"
                                    : "text-slate-900 dark:text-slate-100",
                                )}
                              >
                                {fmtInr(r.monthly_income)}
                              </td>
                            </tr>
                          ))}
                          <tr className="bg-slate-50 font-semibold dark:bg-slate-800/80">
                            <td className="px-3.5 py-2.5 text-slate-900 dark:text-slate-100">
                              Total used
                            </td>
                            <td className="px-3.5 py-2.5 text-right text-slate-900 dark:text-slate-100">
                              {fmtInr(s.annuity_preview.total_available_monthly)}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                  <p className="mt-2.5 text-[0.82rem] leading-relaxed text-slate-600 dark:text-slate-400">
                    Funded by income/yield only — ESOP, RSU, FD and funds keep their principal; the RSU
                    tracker&apos;s remaining balance is unchanged.
                  </p>
                </div>
                </NavSection>
              ) : null}

              {/* Goal allocations — cards like reference HTML */}
              {s.goal_allocation_preview && s.goal_allocation_preview.length > 0 ? (
                <NavSection id="goals" label="Goal allocations" icon={Flag} group="Goals" order={125} replacedBy="goal-summary">
                <div className="mb-7">
                  <ReviewSectionTitle icon={Flag}>
                    Goal allocations
                  </ReviewSectionTitle>
                  <div className="space-y-4">
                    {s.goal_allocation_preview.map((g, idx) => {
                      const status = deriveGoalStatus(g);
                      const gap = Number(g.corpus_gap ?? 0);
                      const partial = status === "partial_funded" || gap > 0;
                      const rsuYearsLabel = getRsuYearsUtilizedLabel(
                        g.funded_from_preview,
                      );
                      return (
                        <div
                          key={`${g.goal_name}-${idx}`}
                          className={cn(
                            "rounded-lg border bg-slate-50 p-3.5 sm:p-4 dark:bg-slate-800/50",
                            partial
                              ? "border-amber-300 dark:border-amber-700"
                              : "border-slate-200 dark:border-slate-700",
                          )}
                        >
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <strong className="text-[0.95rem] text-slate-900 dark:text-slate-100">
                              {g.goal_name}
                            </strong>
                            <div className="flex flex-wrap items-center gap-2">
                              {isEducationGoal(g.goal_name) && g.destination ? (
                                <span
                                  className={cn(
                                    "inline-block rounded-xl px-2.5 py-0.5 text-[0.75rem] font-bold uppercase",
                                    destinationBadgeClass(g.destination),
                                  )}
                                >
                                  {g.destination}
                                </span>
                              ) : null}
                              <span
                                className={cn(
                                  "inline-block rounded-xl px-2.5 py-0.5 text-[0.75rem] font-bold uppercase",
                                  status === "funded" &&
                                    "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200",
                                  (status === "partial_funded" || status === "mostly_funded") &&
                                    "bg-amber-50 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200",
                                  status === "not_funded" &&
                                    "bg-red-50 text-red-800 dark:bg-red-950/50 dark:text-red-300",
                                )}
                              >
                                {status.replaceAll("_", " ")}
                              </span>
                            </div>
                          </div>
                          <div className="mb-2.5 text-[0.82rem] text-slate-500 dark:text-slate-400">
                            {g.start_year != null && g.end_year != null ? (
                              <>
                                Starts{" "}
                                <strong className="text-slate-800 dark:text-slate-200">
                                  {g.start_year}
                                </strong>
                                {" · "}
                                Ends{" "}
                                <strong className="text-slate-800 dark:text-slate-200">
                                  {g.end_year}
                                </strong>
                              </>
                            ) : (
                              <>
                                Target year:{" "}
                                <strong className="text-slate-800 dark:text-slate-200">
                                  {g.target_year ?? "—"}
                                </strong>
                              </>
                            )}
                            {" · "}
                            Target corpus:{" "}
                            <strong className="text-slate-800 dark:text-slate-200">
                              {fmtInr(g.target_corpus)}
                            </strong>
                            {partial && gap > 0 ? (
                              <>
                                {" · "}
                                Corpus gap:{" "}
                                <strong className="text-orange-800 dark:text-orange-400">
                                  {fmtInr(gap)}
                                </strong>
                              </>
                            ) : null}
                          </div>
                          {rsuYearsLabel ? (
                            <p className="mb-2.5 text-[0.82rem] text-slate-600 dark:text-slate-300">
                              RSU utilized:{" "}
                              <strong className="text-slate-800 dark:text-slate-200">
                                {rsuYearsLabel}
                              </strong>
                            </p>
                          ) : null}
                          {g.funded_from_preview && g.funded_from_preview.length > 0 ? (
                            <div className="mt-2">
                              <FundingTable rows={g.funded_from_preview} />
                            </div>
                          ) : null}
                          {(status === "mostly_funded" || status === "partial_funded" ||
                            status === "not_funded") &&
                          (g.notes?.length || gap > 0) ? (
                            <div className="mt-3 border-l-4 border-amber-500 bg-amber-50 py-2.5 pl-3 pr-2 text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
                              <p className="mb-1 text-[0.78rem] font-bold uppercase tracking-wide text-amber-900 dark:text-amber-300">
                                Action required
                              </p>
                              <div className="text-[0.85rem] leading-relaxed">
                                {g.notes?.length ? (
                                  <ul className="list-inside list-disc space-y-1">
                                    {g.notes.map((n, j) => (
                                      <li key={j}>{n}</li>
                                    ))}
                                  </ul>
                                ) : (
                                  <p>
                                    Corpus gap of {fmtInr(gap)} remains for this
                                    goal.
                                  </p>
                                )}
                              </div>
                            </div>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
                </NavSection>
              ) : null}

              {s.ssy_summary_preview && s.ssy_summary_preview.length > 0 &&
              !activePreview?.data?.assets?.categories.some((c) => c.key === "ssy") ? (
                <NavSection id="ssy" label="Sukanya Samriddhi" icon={HandCoins} group="Assets" order={335}>
                  <SsyTrackerSection rows={s.ssy_summary_preview} />
                </NavSection>
              ) : null}

              {/* Prioritized goals table */}
              {s.sorted_goals_preview && s.sorted_goals_preview.length > 0 ? (
                <NavSection id="priority" label="Prioritized goals" icon={ListNumbers} group="Goals" order={115} mergeInto="goal-summary">
                <div className="mb-7">
                  <ReviewSectionTitle icon={Bank}>
                    Prioritized goals
                  </ReviewSectionTitle>
                  {s.goal_order_source === "advisor" ? (
                    <p className="-mt-1 mb-2 text-[0.78rem] text-slate-500 dark:text-slate-400">
                      Order set by the advisor; goals are funded top to bottom.
                    </p>
                  ) : null}
                  <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                    <table className="min-w-full border-collapse text-[0.83rem]">
                      <thead>
                        <tr className="border-b-2 border-slate-200 bg-slate-100 text-left text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                          <th className="px-2.5 py-1.5 font-semibold">#</th>
                          <th className="px-2.5 py-1.5 font-semibold">Goal</th>
                          <th className="px-2.5 py-1.5 font-semibold">Year</th>
                          <th className="px-2.5 py-1.5 font-semibold">Corpus</th>
                          <th className="px-2.5 py-1.5 font-semibold">AI score</th>
                        </tr>
                      </thead>
                      <tbody>
                        {s.sorted_goals_preview.map((row, i) => (
                          <tr
                            key={i}
                            className="border-b border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/50"
                          >
                            <td className="px-2.5 py-1.5 font-semibold text-slate-700 dark:text-slate-300">
                              {row.priority_rank ?? i + 1}
                            </td>
                            <td className="px-2.5 py-1.5 text-slate-800 dark:text-slate-200">
                              {row.goal_name}
                            </td>
                            <td className="px-2.5 py-1.5">
                              {row.target_year ?? "—"}
                            </td>
                            <td className="px-2.5 py-1.5">
                              {fmtInr(row.corpus_needed)}
                            </td>
                            <td className="px-2.5 py-1.5">
                              {row.priority_score ?? "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                </NavSection>
              ) : null}
              </SectionNavigator>
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}
