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
import type { PlanInputSnapshot } from "@/lib/planInputValidation";

const snapshot: PlanInputSnapshot = {
  rates: { epf: "8.50", ppf: "7.10", nps: "10.00", mf: "12.00", rsu: "10.00" },
  educationTargets: {},
  desiredMonthlyAnnuity: "50000",
  retirementAge: "60",
};

function renderWithSummary(extra: Partial<PlanSummary>) {
  const summary: PlanSummary = {
    client_name: "Test Client",
    spending_behavior: { saving_ratio: 0.25, expense_ratio: 0.75, red_flag: false },
    liquidity_flag: "OK",
    flexibility: "Medium",
    ...extra,
  };
  const tab: PlanTab = {
    id: "tab-1",
    label: "Master Plan",
    overrides: null,
    summary,
    workflowState: { done: true },
    appliedRates: emptyAppliedRates(),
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
      educationBlocks={[]}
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

const preview: NonNullable<PlanSummary["loan_prepayment_preview"]> = {
  affordability: { emi_ratio: 0.173, status: "normal", notes: [] },
  recommended_strategy_by_loan: [
    {
      type: "Home loan",
      priority_score: 55,
      strategy: "immediate",
      treatment: "reduce_tenure",
      total_prepaid: 200000,
      interest_saved: 310000,
      economic_benefit: 42000,
      new_close_date: "2034-11-01",
      revised_emi: 38000,
      reason: "highest_economic_benefit",
      payments: [{ date: "2026-11-15", amount: 200000, reason: "Immediate" }],
    },
    {
      type: "Car loan",
      priority_score: 41.5,
      strategy: "no_extra_payment",
      treatment: null,
      total_prepaid: 0,
      interest_saved: 0,
      new_close_date: "2029-11-01",
      revised_emi: 15000,
      reason: "no_material_economic_benefit",
      payments: [],
    },
  ],
  liquidity_today: {
    eligible_assets: 800000,
    emergency_reserve_required: 480000,
    additional_reserve: 480000,
    near_term_reserve: 120000,
    safe_capacity: 200000,
  },
  missing_inputs: ["Home loan: lender minimum prepayment amount"],
  advisor_approval_status: "pending_advisor_review",
  goal_safeguard_rejection: null,
};

describe("FinancialPlanPanel loan prepayment section", () => {
  it("renders affordability, liquidity and one row per loan", () => {
    renderWithSummary({ loan_prepayment_preview: preview });

    expect(screen.getByText("Loan prepayment")).toBeInTheDocument();
    expect(screen.getByText("17.3%")).toBeInTheDocument();
    expect(screen.getByText("Normal")).toBeInTheDocument();
    expect(screen.getByText("Safe capacity today")).toBeInTheDocument();
    expect(screen.getByText("Home loan")).toBeInTheDocument();
    expect(screen.getByText("Immediate")).toBeInTheDocument();
    expect(screen.getByText("Reduce tenure")).toBeInTheDocument();
    expect(screen.getByText("₹3,10,000")).toBeInTheDocument();
    expect(screen.getByText("No extra payment")).toBeInTheDocument();
    expect(screen.getByText(/Pending advisor approval/)).toBeInTheDocument();
    expect(screen.getByText(/lender minimum prepayment amount/)).toBeInTheDocument();
    expect(
      screen.queryByText(/would reduce goal funding/),
    ).not.toBeInTheDocument();
  });

  it("shows the goal-safeguard note when the schedule was rejected", () => {
    renderWithSummary({
      loan_prepayment_preview: {
        ...preview,
        goal_safeguard_rejection: { gap_increase: 250000 },
      },
    });
    expect(
      screen.getByText("Prepayment was not recommended because it would reduce goal funding."),
    ).toBeInTheDocument();
  });

  it("is hidden when the plan has no loans", () => {
    renderWithSummary({ loan_prepayment_preview: null });
    expect(screen.queryByText("Loan prepayment")).not.toBeInTheDocument();
  });
});
