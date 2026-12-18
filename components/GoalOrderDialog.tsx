"use client";

import * as React from "react";
import { ArrowDown, ArrowUp, ListOrdered, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";

/** One goal as the paused plan reports it (POST /financial-plan/run, plan 0012). */
export type GoalOrderItem = {
  goal_key: string;
  goal_name: string;
  target_year: number;
  target_corpus?: number | null;
  corpus_needed?: number | null;
  priority_score?: number | null;
  suggested_rank: number;
  mostly_funded?: boolean;
};

function fmtInr(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return "—";
  return `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

/**
 * The advisor sets the order goals are funded in. Opens in the AI-suggested order;
 * Continue returns the goal keys, first goal first.
 */
export function GoalOrderDialog({
  goals,
  note,
  busy = false,
  onConfirm,
  onCancel,
}: {
  goals: GoalOrderItem[];
  note?: string | null;
  busy?: boolean;
  onConfirm: (goalKeys: string[]) => void;
  onCancel: () => void;
}) {
  const suggested = React.useMemo(
    () => [...goals].sort((a, b) => a.suggested_rank - b.suggested_rank),
    [goals],
  );
  const [order, setOrder] = React.useState<GoalOrderItem[]>(suggested);
  React.useEffect(() => setOrder(suggested), [suggested]);

  const changed = order.some((g, i) => g.goal_key !== suggested[i]?.goal_key);

  const move = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    setOrder((prev) => {
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="goal-order-title"
    >
      <div className="mx-4 flex max-h-[90vh] w-full max-w-[620px] flex-col rounded-2xl bg-white shadow-2xl dark:bg-gray-900">
        <div className="border-b border-slate-200 px-7 pb-4 pt-6 dark:border-slate-700">
          <div className="flex items-center gap-2 text-[0.72rem] font-bold uppercase tracking-widest text-[#1a365d] dark:text-sky-300">
            <ListOrdered className="h-4 w-4" />
            Goal priority
          </div>
          <h2
            id="goal-order-title"
            className="mt-1 text-lg font-bold text-slate-900 dark:text-slate-100"
          >
            In what order should the goals be funded?
          </h2>
          <p className="mt-1 text-[0.85rem] text-slate-600 dark:text-slate-300">
            The first goal gets the monthly surplus and savings first. This is the AI
            suggestion — move goals up or down, then continue.
          </p>
          {note ? (
            <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-[0.8rem] text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
              {note}
            </p>
          ) : null}
        </div>

        <ol className="flex-1 space-y-2 overflow-y-auto px-7 py-4" aria-label="Goal order">
          {order.map((g, i) => (
            <li
              key={g.goal_key}
              data-testid="goal-order-row"
              className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-800/60"
            >
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1a365d] text-sm font-bold text-white">
                {i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                    {g.goal_name}
                  </span>
                  {g.mostly_funded ? (
                    <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[0.68rem] font-semibold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">
                      Mostly funded
                    </span>
                  ) : null}
                </div>
                <div className="text-[0.78rem] text-slate-500 dark:text-slate-400">
                  Due {g.target_year} · needs {fmtInr(g.corpus_needed)}
                  {" · "}AI suggestion #{g.suggested_rank}
                  {g.priority_score != null ? ` (score ${g.priority_score})` : ""}
                </div>
              </div>
              <div className="flex shrink-0 gap-1">
                <button
                  type="button"
                  onClick={() => move(i, -1)}
                  disabled={busy || i === 0}
                  aria-label={`Move ${g.goal_name} up`}
                  className="rounded-md border border-slate-300 bg-white p-1.5 text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => move(i, 1)}
                  disabled={busy || i === order.length - 1}
                  aria-label={`Move ${g.goal_name} down`}
                  className="rounded-md border border-slate-300 bg-white p-1.5 text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200"
                >
                  <ArrowDown className="h-4 w-4" />
                </button>
              </div>
            </li>
          ))}
        </ol>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-7 py-4 dark:border-slate-700">
          <button
            type="button"
            onClick={() => setOrder(suggested)}
            disabled={busy || !changed}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 transition hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 dark:text-slate-300"
          >
            <RotateCcw className="h-4 w-4" />
            Reset to AI order
          </button>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onConfirm(order.map((g) => g.goal_key))}
              disabled={busy}
              className={cn(
                "rounded-lg px-5 py-2 text-sm font-semibold text-white transition",
                "bg-[#2b6cb0] hover:bg-[#2c5282] disabled:cursor-not-allowed disabled:opacity-50",
              )}
            >
              Continue with this order
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
