/**
 * @vitest-environment jsdom
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  FinancialPlanPanel,
  emptyAppliedRates,
  type PlanSummary,
  type PlanTab,
} from "../FinancialPlanPanel";
import type { EducationChildBlock } from "@/lib/educationPlanningView";
import type { PlanInputSnapshot } from "@/lib/planInputValidation";

const educationBlocks: EducationChildBlock[] = [
  {
    name: "Aarav",
    age: 10,
    airtableSlot: 1,
    hasPg: false,
    ug: {
      stream: "Engineering",
      destination: "Domestic",
      duration: 4,
      targetYear: 2034,
      startYear: 2030,
      endYear: 2034,
      currentCost: null,
      futureCost: null,
      corpusGap: null,
      status: null,
    },
    pg: null,
  },
];

const snapshot: PlanInputSnapshot = {
  rates: { epf: "8.50", ppf: "7.10", nps: "10.00", mf: "12.00", rsu: "10.00" },
  educationTargets: { Aarav: { ug: "2500000" } },
  desiredMonthlyAnnuity: "50000",
  retirementAge: "60",
};

function makeSummary(goalAllocationPreview: PlanSummary["goal_allocation_preview"]): PlanSummary {
  return {
    client_name: "Test Client",
    spending_behavior: { saving_ratio: 0.25, expense_ratio: 0.75, red_flag: false },
    liquidity_flag: "OK",
    flexibility: "Medium",
    goal_allocation_preview: goalAllocationPreview,
  };
}

function renderWithSummary(summary: PlanSummary) {
  const tab: PlanTab = {
    id: "tab-1",
    label: "Master Plan",
    summary,
    workflowState: { done: true },
    appliedRates: emptyAppliedRates(),
    overrides: null,
    inputSnapshot: snapshot,
  };

  return render(
    <FinancialPlanPanel
      recordId="rec123"
      planOverrides={null}
      originalRates={emptyAppliedRates()}
      planTabs={[tab]}
      activeTabId="tab-1"
      onActiveTabChange={() => {}}
      onPlanComplete={() => {}}
      educationBlocks={educationBlocks}
      educationTargets={snapshot.educationTargets}
      desiredMonthlyAnnuity={snapshot.desiredMonthlyAnnuity}
      onDesiredMonthlyAnnuityChange={() => {}}
      retirementAge={snapshot.retirementAge}
      onRetirementAgeChange={() => {}}
      makePlanBlockReason={null}
      currentInputSnapshot={snapshot}
    />,
  );
}

describe("Plan cash-flow warnings", () => {
  it("shows the current deficit independently of the spending ratio", () => {
    renderWithSummary({ ...makeSummary([]), monthly_surplus: -125000 });
    expect(screen.getByRole("alert")).toHaveTextContent("1,25,000 per month");
    expect(screen.getByText("Monthly deficit")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Download PPT/i })).toBeEnabled();
  });

  it("distinguishes projected cash exhaustion from recurring deficits", () => {
    renderWithSummary({ ...makeSummary([]), monthly_surplus: 10000, cashflow_warning: {
      deficit_months: 0, first_deficit_month: null, peak_monthly_deficit: 0,
      first_cash_shortfall_month: 8, peak_cash_shortfall: 27000,
    } });
    const warning = screen.getByRole("alert");
    expect(warning).toHaveTextContent("Projected cash shortfall");
    expect(warning).toHaveTextContent("in month 8");
    expect(warning).toHaveTextContent("27,000");
    expect(warning).not.toHaveTextContent("Cash-flow deficit");
  });

  it("shows recurring deficit duration even when savings cover it", () => {
    renderWithSummary({ ...makeSummary([]), monthly_surplus: -2000, cashflow_warning: {
      deficit_months: 6, first_deficit_month: 1, peak_monthly_deficit: 2000,
      first_cash_shortfall_month: null, peak_cash_shortfall: 0,
    } });
    expect(screen.getByRole("alert")).toHaveTextContent("6 months before retirement");
    expect(screen.getByRole("alert")).not.toHaveTextContent("below zero");
  });

  it("says how much is kept aside for the deficit, and when it is not enough", () => {
    renderWithSummary({ ...makeSummary([]), monthly_surplus: -42000,
      deficit_reserve: { reserved: 2500000, needed: 5544000 } });
    const warning = screen.getByRole("alert");
    expect(warning).toHaveTextContent("₹25,00,000 of savings is kept aside");
    expect(warning).toHaveTextContent("needs ₹55,44,000");
  });

  it("does not ask for more when the reserve is enough", () => {
    renderWithSummary({ ...makeSummary([]), monthly_surplus: -2000,
      deficit_reserve: { reserved: 24000, needed: 24000 } });
    expect(screen.getByRole("alert")).toHaveTextContent("₹24,000 of savings is kept aside");
    expect(screen.getByRole("alert")).not.toHaveTextContent("Covering it until retirement");
  });

  it.each([null, 0, 5000])("stays hidden for surplus %s without a forecast warning", (value) => {
    renderWithSummary({ ...makeSummary([]), monthly_surplus: value });
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("FinancialPlanPanel goal allocation destination badge", () => {
  it("shows the remaining gap as mostly funded", () => {
    renderWithSummary(makeSummary([{
      goal_name: "Retirement",
      target_corpus: 100000,
      corpus_gap: 10000,
      start_year: 2030,
      end_year: 2035,
      filter: [{ type: "mostly_funded" }],
    }]));
    expect(screen.getByText("mostly funded")).toBeInTheDocument();
  });

  it("shows Domestic badge left of FUNDED for education goals", () => {
    renderWithSummary(
      makeSummary([
        {
          goal_name: "Asha UG",
          destination: "Domestic",
          target_corpus: 5_000_000,
          corpus_gap: 0,
          start_year: 2030,
          end_year: 2035,
          filter: [{ type: "funded" }],
        },
      ]),
    );

    expect(screen.getByText("Asha UG")).toBeInTheDocument();
    expect(screen.getByText("Domestic")).toBeInTheDocument();
    expect(screen.getByText("funded")).toBeInTheDocument();
  });

  it("does not show destination badge for retirement goals", () => {
    renderWithSummary(
      makeSummary([
        {
          goal_name: "Retirement",
          target_corpus: 10_000_000,
          corpus_gap: 0,
          target_year: 2045,
          filter: [{ type: "funded" }],
        },
      ]),
    );

    expect(screen.getByText("Retirement")).toBeInTheDocument();
    expect(screen.queryByText("Domestic")).not.toBeInTheDocument();
    expect(screen.queryByText("International")).not.toBeInTheDocument();
    expect(screen.getByText("funded")).toBeInTheDocument();
  });
});
