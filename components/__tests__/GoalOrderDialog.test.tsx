/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { GoalOrderDialog, type GoalOrderItem } from "../GoalOrderDialog";

const goals: GoalOrderItem[] = [
  { goal_key: "g2", goal_name: "Car", target_year: 2029, corpus_needed: 357305, suggested_rank: 3 },
  { goal_key: "g3", goal_name: "Retirement", target_year: 2055, corpus_needed: 97478722, priority_score: 5.4, suggested_rank: 1 },
  { goal_key: "g0", goal_name: "Vaccation", target_year: 2027, corpus_needed: 318000, priority_score: 2.8, suggested_rank: 2, mostly_funded: true },
];

const rowNames = () =>
  screen.getAllByTestId("goal-order-row").map((r) => within(r).getAllByText(/\S/)[1].textContent);

describe("GoalOrderDialog", () => {
  it("opens in the AI-suggested order with year, amount and score", () => {
    render(<GoalOrderDialog goals={goals} onConfirm={vi.fn()} onCancel={vi.fn()} />);
    expect(rowNames()).toEqual(["Retirement", "Vaccation", "Car"]);
    const retirement = screen.getAllByTestId("goal-order-row")[0];
    expect(within(retirement).getByText("₹9,74,78,722")).toBeInTheDocument();
    expect(within(retirement).getByText("by 2055")).toBeInTheDocument();
    expect(within(retirement).getByTitle("AI priority score 5.4")).toHaveTextContent("#1");
    expect(screen.getByText("Mostly funded")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Move Retirement up/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Move Car down/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Reset to AI order/ })).toBeDisabled();
  });

  it("reorders, resets, and confirms the goal keys first-to-last", () => {
    const onConfirm = vi.fn();
    render(<GoalOrderDialog goals={goals} onConfirm={onConfirm} onCancel={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: /Move Retirement down/ }));
    fireEvent.click(screen.getByRole("button", { name: /Move Car up/ }));
    expect(rowNames()).toEqual(["Vaccation", "Car", "Retirement"]);

    fireEvent.click(screen.getByRole("button", { name: /Reset to AI order/ }));
    expect(rowNames()).toEqual(["Retirement", "Vaccation", "Car"]);

    fireEvent.click(screen.getByRole("button", { name: /Move Car up/ }));
    fireEvent.click(screen.getByRole("button", { name: /Continue with this order/ }));
    expect(onConfirm).toHaveBeenCalledWith(["g3", "g2", "g0"]);
  });

  it("cancels and shows the fallback note", () => {
    const onCancel = vi.fn();
    render(
      <GoalOrderDialog
        goals={goals}
        note="AI scoring unavailable (RuntimeError); suggested by target year."
        onConfirm={vi.fn()}
        onCancel={onCancel}
      />,
    );
    expect(screen.getByText(/AI scoring unavailable/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalled();
  });
});
