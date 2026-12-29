"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { restrictToParentElement, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { CSS } from "@dnd-kit/utilities";
import { ArrowCounterClockwise, CaretDown, CaretUp, DotsSixVertical, WarningCircle } from "@phosphor-icons/react";
import { BTN_PRIMARY, BTN_SECONDARY, ModalShell } from "./ui/Modal";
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

/** Shared column grid for the header and every row, so everything lines up like a table. */
const GRID = "grid grid-cols-[20px_28px_minmax(0,1fr)_120px_64px_60px] items-center gap-x-3";

/** Controls that stay quiet until the row is hovered or focused (always shown on touch screens). */
const REVEAL =
  "opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100";

const ARROW =
  "inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-canvas hover:text-heading disabled:pointer-events-none disabled:opacity-25";

function GoalRowCells({
  goal,
  index,
  count,
  busy,
  onMove,
  handleProps,
  lifted = false,
}: {
  goal: GoalOrderItem;
  index: number;
  count: number;
  busy: boolean;
  onMove?: (index: number, delta: -1 | 1) => void;
  handleProps?: React.HTMLAttributes<HTMLButtonElement> & { ref?: (el: HTMLElement | null) => void };
  lifted?: boolean;
}) {
  const shift = goal.suggested_rank - (index + 1); // > 0: placed higher than the AI suggested
  return (
    <>
      <button
        type="button"
        aria-label={`Drag ${goal.goal_name}`}
        disabled={busy}
        {...handleProps}
        className={cn(
          "inline-flex h-8 w-5 touch-none items-center justify-center rounded text-muted-foreground/70 hover:text-heading",
          lifted ? "cursor-grabbing opacity-100" : cn("cursor-grab", REVEAL),
        )}
      >
        <DotsSixVertical size={15} weight="bold" />
      </button>

      <span
        key={`${goal.goal_key}-${index}`}
        className={cn(
          "goal-rank-pop figure text-center text-[15px] font-semibold",
          index === 0 ? "text-blue-700 dark:text-blue-300" : "text-muted-foreground",
        )}
      >
        {index + 1}
      </span>

      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-heading">{goal.goal_name}</p>
        {goal.mostly_funded ? (
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-green-700 dark:text-green-400">
            <span className="h-1.5 w-1.5 rounded-full bg-green-500" aria-hidden />
            Mostly funded
          </p>
        ) : null}
      </div>

      <div className="figure text-right">
        <p className="text-sm text-heading">{fmtInr(goal.corpus_needed)}</p>
        <p className="text-xs text-muted-foreground">by {goal.target_year}</p>
      </div>

      <div
        className="figure text-right text-xs text-muted-foreground"
        title={goal.priority_score != null ? `AI priority score ${goal.priority_score}` : undefined}
      >
        <span>#{goal.suggested_rank}</span>
        {shift !== 0 ? (
          <span
            key={shift}
            className={cn(
              "goal-rank-pop ml-1 inline-flex items-center font-medium",
              shift > 0 ? "text-blue-700 dark:text-blue-300" : "text-muted-foreground",
            )}
            aria-label={shift > 0 ? `moved up ${shift}` : `moved down ${-shift}`}
          >
            {shift > 0 ? <CaretUp size={10} weight="fill" /> : <CaretDown size={10} weight="fill" />}
            {Math.abs(shift)}
          </span>
        ) : null}
      </div>

      <div className={cn("flex justify-end", lifted ? "opacity-0" : REVEAL)}>
        <button
          type="button"
          onClick={() => onMove?.(index, -1)}
          disabled={busy || index === 0 || lifted}
          aria-label={`Move ${goal.goal_name} up`}
          className={ARROW}
        >
          <CaretUp size={14} weight="bold" />
        </button>
        <button
          type="button"
          onClick={() => onMove?.(index, 1)}
          disabled={busy || index === count - 1 || lifted}
          aria-label={`Move ${goal.goal_name} down`}
          className={ARROW}
        >
          <CaretDown size={14} weight="bold" />
        </button>
      </div>
    </>
  );
}

function SortableGoalRow({
  goal,
  index,
  count,
  busy,
  highlighted,
  onMove,
}: {
  goal: GoalOrderItem;
  index: number;
  count: number;
  busy: boolean;
  highlighted: boolean;
  onMove: (index: number, delta: -1 | 1) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: goal.goal_key,
    disabled: busy,
    // Animate every reorder (arrows and reset too), not just drags.
    animateLayoutChanges: () => true,
    transition: { duration: 260, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
  });

  return (
    <li
      ref={setNodeRef}
      data-testid="goal-order-row"
      style={{ transform: CSS.Translate.toString(transform), transition, animationDelay: `${index * 40}ms` }}
      className={cn(
        GRID,
        "goal-row-enter group relative bg-surface py-3 pl-3 pr-2 transition-colors duration-300",
        isDragging
          ? "z-0 bg-canvas [&>*]:invisible"
          : highlighted
            ? "bg-blue-50/50 dark:bg-blue-950/20"
            : "hover:bg-canvas/70",
      )}
    >
      <GoalRowCells
        goal={goal}
        index={index}
        count={count}
        busy={busy}
        onMove={onMove}
        handleProps={{ ...attributes, ...listeners, ref: setActivatorNodeRef }}
      />
    </li>
  );
}

/**
 * The advisor sets the order goals are funded in. Opens in the AI-suggested order;
 * Continue returns the goal keys, first goal first. Rows can be dragged by the grip
 * (mouse, touch or keyboard) or nudged with the arrows.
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
  // Reset to the suggestion only when the goals change. Done during render (not in an
  // effect) so a reorder made right after the dialog opens can't be overwritten.
  const [seededFrom, setSeededFrom] = React.useState(suggested);
  if (seededFrom !== suggested) {
    setSeededFrom(suggested);
    setOrder(suggested);
  }

  const changed = order.some((g, i) => g.goal_key !== suggested[i]?.goal_key);
  const [lastMoved, setLastMoved] = React.useState<string | null>(null);
  const [dragging, setDragging] = React.useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const move = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    setLastMoved(order[index].goal_key);
    setOrder((prev) => arrayMove(prev, index, target));
  };

  const onDragStart = (e: DragStartEvent) => setDragging(String(e.active.id));
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null);
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    setLastMoved(String(active.id));
    setOrder((prev) => {
      const from = prev.findIndex((g) => g.goal_key === active.id);
      const to = prev.findIndex((g) => g.goal_key === over.id);
      return from < 0 || to < 0 ? prev : arrayMove(prev, from, to);
    });
  };

  const dragIndex = dragging ? order.findIndex((g) => g.goal_key === dragging) : -1;

  return (
    <ModalShell labelledBy="goal-order-title" className="flex max-h-[90vh] max-w-[680px] flex-col">
      <header className="flex items-start justify-between gap-6 px-7 pb-5 pt-7">
        <div className="min-w-0">
          <h2 id="goal-order-title" className="font-display text-lg font-semibold tracking-[-0.015em] text-heading">
            In what order should the goals be funded?
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Goals higher in the list receive surplus and savings first. Drag to reorder.
          </p>
        </div>
        <span className="figure shrink-0 pt-1 text-xs text-muted-foreground">{order.length} goals</span>
      </header>

      {note ? (
        <p className="mx-7 mb-4 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <WarningCircle size={15} weight="duotone" className="mt-px shrink-0" />
          {note}
        </p>
      ) : null}

      <div className="mx-7 flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border">
        <div
          aria-hidden
          className={cn(
            GRID,
            "border-b border-border bg-canvas/70 py-2 pl-3 pr-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground",
          )}
        >
          <span />
          <span className="text-center">#</span>
          <span>Goal</span>
          <span className="text-right">Needs</span>
          <span className="text-right">AI rank</span>
          <span />
        </div>

        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          modifiers={[restrictToVerticalAxis, restrictToParentElement]}
          onDragStart={onDragStart}
          onDragEnd={onDragEnd}
          onDragCancel={() => setDragging(null)}
        >
          <SortableContext items={order.map((g) => g.goal_key)} strategy={verticalListSortingStrategy}>
            <ol className="relative min-h-0 flex-1 divide-y divide-border overflow-y-auto" aria-label="Goal order">
              {order.map((g, i) => (
                <SortableGoalRow
                  key={g.goal_key}
                  goal={g}
                  index={i}
                  count={order.length}
                  busy={busy}
                  highlighted={lastMoved === g.goal_key}
                  onMove={move}
                />
              ))}
            </ol>
          </SortableContext>
          {/* Portalled to <body>: the dialog card is transformed, which would offset a fixed overlay. */}
          {typeof document !== "undefined" &&
            createPortal(
              <DragOverlay zIndex={200} dropAnimation={{ duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }}>
                {dragIndex >= 0 ? (
                  <div
                    className={cn(
                      GRID,
                      "goal-row-lift cursor-grabbing rounded-lg border border-border bg-surface py-3 pl-3 pr-2 shadow-[0_12px_28px_-10px_rgba(11,14,30,0.25)] dark:shadow-[0_12px_28px_-10px_rgba(0,0,0,0.7)]",
                    )}
                  >
                    <GoalRowCells goal={order[dragIndex]} index={dragIndex} count={order.length} busy={busy} lifted />
                  </div>
                ) : null}
              </DragOverlay>,
              document.body,
            )}
        </DndContext>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-3 px-7 pb-6 pt-5">
        <button
          type="button"
          onClick={() => {
            setLastMoved(null);
            setOrder(suggested);
          }}
          disabled={busy || !changed}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-heading disabled:pointer-events-none disabled:opacity-0"
        >
          <ArrowCounterClockwise size={15} weight="bold" />
          Reset to AI order
        </button>
        <div className="flex gap-2">
          <button type="button" onClick={onCancel} disabled={busy} className={BTN_SECONDARY}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm(order.map((g) => g.goal_key))}
            disabled={busy}
            className={BTN_PRIMARY}
          >
            Continue with this order
          </button>
        </div>
      </footer>
    </ModalShell>
  );
}
