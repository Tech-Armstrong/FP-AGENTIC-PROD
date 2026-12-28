/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  FinancialPlanPanel,
  emptyAppliedRates,
  type PlanSummary,
} from "../FinancialPlanPanel";
import type { PlanInputSnapshot } from "@/lib/planInputValidation";

const snapshot: PlanInputSnapshot = {
  rates: { epf: "8.50", ppf: "7.10", nps: "10.00", mf: "12.00", rsu: "10.00" },
  educationTargets: {},
  desiredMonthlyAnnuity: "50000",
  retirementAge: "60",
};

const summary: PlanSummary = {
  client_name: "Test Client",
  goal_order_source: "advisor",
  sorted_goals_preview: [
    { goal_name: "Car", priority_rank: 1, priority_score: 1.3, target_year: 2029, corpus_needed: 357305 },
    { goal_name: "Retirement", priority_rank: 2, priority_score: 5.4, target_year: 2055, corpus_needed: 97478722 },
  ],
};

const paused = {
  ok: true,
  status: "awaiting_goal_order",
  thread_id: "t-123",
  note: "",
  goals: [
    { goal_key: "g1", goal_name: "Retirement", target_year: 2055, corpus_needed: 97478722, priority_score: 5.4, suggested_rank: 1 },
    { goal_key: "g0", goal_name: "Car", target_year: 2029, corpus_needed: 357305, priority_score: 1.3, suggested_rank: 2 },
  ],
};

function jsonResponse(body: unknown, ok = true) {
  return { ok, json: async () => body };
}

function renderPanel(onPlanComplete = vi.fn(), planTabs: Parameters<typeof FinancialPlanPanel>[0]["planTabs"] = []) {
  render(
    <FinancialPlanPanel
      recordId="rec123"
      planOverrides={null}
      originalRates={emptyAppliedRates()}
      planTabs={planTabs}
      activeTabId={planTabs[0]?.id ?? null}
      onActiveTabChange={() => {}}
      onPlanComplete={onPlanComplete}
      educationBlocks={[]}
      educationTargets={{}}
      desiredMonthlyAnnuity="50000"
      onDesiredMonthlyAnnuityChange={() => {}}
      retirementAge="60"
      onRetirementAgeChange={() => {}}
      makePlanBlockReason={null}
      currentInputSnapshot={snapshot}
    />,
  );
  return onPlanComplete;
}

describe("FinancialPlanPanel goal order (human in the loop)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("pauses for the goal order, then resumes with the advisor's order", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(paused))
      .mockResolvedValueOnce(jsonResponse({ ok: true, status: "complete", summary, workflow_state: { done: true } }));
    vi.stubGlobal("fetch", fetchMock);
    const onPlanComplete = renderPanel();

    fireEvent.click(screen.getByRole("button", { name: /Make plan/i }));

    const runBody = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/financial-plan/run");
    expect(runBody.interactive_goal_order).toBe(true);

    await screen.findByRole("dialog", { name: /In what order should the goals be funded/ });
    expect(onPlanComplete).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Move Car up/ }));
    fireEvent.click(screen.getByRole("button", { name: /Continue with this order/ }));

    await waitFor(() => expect(onPlanComplete).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[1][0]).toBe("/api/financial-plan/resume");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ thread_id: "t-123", goal_order: ["g0", "g1"] });
    expect(onPlanComplete).toHaveBeenCalledWith(
      expect.objectContaining({ summary, label: "Master Plan", inputSnapshot: snapshot }),
    );
    expect(screen.queryByRole("dialog", { name: /In what order/ })).toBeNull();
  });

  it("cancel closes the dialog, frees the paused run, and makes no plan", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(paused))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    const onPlanComplete = renderPanel();

    fireEvent.click(screen.getByRole("button", { name: /Make plan/i }));
    await screen.findByRole("dialog", { name: /In what order/ });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog", { name: /In what order/ })).toBeNull();
    expect(fetchMock.mock.calls[1][0]).toBe("/api/financial-plan/cancel");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ thread_id: "t-123" });
    expect(screen.getByText(/Plan cancelled/)).toBeInTheDocument();
    expect(onPlanComplete).not.toHaveBeenCalled();
  });

  it("shows the server's message when the paused plan has expired", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(jsonResponse(paused))
        .mockResolvedValueOnce(jsonResponse({ detail: "This plan is no longer waiting for a goal order. Click Make plan again." }, false)),
    );
    const onPlanComplete = renderPanel();

    fireEvent.click(screen.getByRole("button", { name: /Make plan/i }));
    await screen.findByRole("dialog", { name: /In what order/ });
    fireEvent.click(screen.getByRole("button", { name: /Continue with this order/ }));

    expect((await screen.findAllByText(/Click Make plan again/)).length).toBeGreaterThan(0);
    expect(onPlanComplete).not.toHaveBeenCalled();
  });

  it("shows the advisor's order as ranks in the prioritized goals table", () => {
    vi.stubGlobal("fetch", vi.fn());
    renderPanel(vi.fn(), [
      { id: "plan-1", label: "Master Plan", overrides: null, appliedRates: emptyAppliedRates(), inputSnapshot: snapshot, summary },
    ]);
    fireEvent.click(screen.getByRole("tab", { name: /Prioritized goals/ }));
    expect(screen.getByText(/Order set by the advisor/)).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "AI score" })).toBeInTheDocument();
  });
});
