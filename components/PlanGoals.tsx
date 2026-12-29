"use client";

import {
  CalendarBlank,
  CaretRight,
  Coins,
  Flag,
  GraduationCap,
  HeartStraight,
  PiggyBank,
  Target,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { SectionTitle } from "./ui/SectionHeading";
import { NavSection, useGoToSection } from "./ui/SectionNavigator";
import { Caption, Note, Panel, Tile, short, swatch } from "./ui/PlanBits";
import { DeckSlideBody, type DeckSlide } from "./DeckSlides";

/** One goal as POST /financial-plan/deck-preview returns it (`goals`). */
export type GoalDetail = {
  key: string;
  raw: string;
  name: string;
  kind: "retirement" | "ug" | "pg" | "marriage" | "other";
  rank: number;
  year?: string | null;
  years_away?: number | null;
  target: string;
  gap?: string | null;
  funded_pct: number;
  status?: string | null;
  note?: string | null;
  sip_today?: string | null;
  sources: { label: string; value: string; amount: number; detail?: string | null }[];
};

/** Overview pages of the deck, drawn in the Goals summary. */
const SUMMARY_SLIDES = [10, 11, 12];
/** Retirement pages of the deck, drawn in the Retirement section. */
const RETIREMENT_SLIDES = [34, 40, 41, 42];
/** Deck pages the Goals sections draw or replace (26 "funding each goal" is the per-goal sections). */
export const GOAL_SLIDES = new Set([...SUMMARY_SLIDES, ...RETIREMENT_SLIDES, 26, 27, 29, 30, 31, 32]);

const KIND_ICON = { retirement: PiggyBank, ug: GraduationCap, pg: GraduationCap, marriage: HeartStraight, other: Target };

const sectionId = (g: GoalDetail) => (g.kind === "retirement" ? "goal-retirement" : g.key);

function statusText(g: GoalDetail) {
  if (g.funded_pct >= 100) return "Fully funded";
  if (g.status === "mostly_funded") return `Mostly funded · ${g.gap ?? ""} to go`.trim();
  if (g.status === "postponed") return "Postponed";
  return g.gap ? `Short by ${g.gap}` : `${g.funded_pct}% funded`;
}

function Ring({ pct, size = 112, stroke = 10, children }: { pct: number; size?: number; stroke?: number; children?: React.ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const good = pct >= 100;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} className="-rotate-90" width={size} height={size} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-muted" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${(Math.min(100, pct) / 100) * c} ${c}`}
          className={cn("ring-draw", good ? "stroke-green-600 dark:stroke-green-400" : "stroke-blue-600 dark:stroke-blue-400")}
          style={{ "--ring-len": c } as React.CSSProperties}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}

/* ── Summary ────────────────────────────────────────────────── */
function GoalsSummary({ goals }: { goals: GoalDetail[] }) {
  const goTo = useGoToSection();
  const years = goals.map((g) => Number(g.year)).filter(Boolean);
  const first = Math.min(new Date().getFullYear(), ...years);
  const last = Math.max(first + 1, ...years);
  const pos = (y: number) => ((y - first) / (last - first)) * 100;
  const funded = goals.filter((g) => g.funded_pct >= 100).length;
  // Labels take the first lane (above / below, then further out) that is clear of the previous label.
  const LANES = [-1, 1, -2, 2];
  const laneEnd: Record<number, number> = {};
  const placed = goals
    .map((g, i) => ({ g, i, at: pos(Number(g.year)) }))
    .filter((x) => x.g.year)
    .sort((a, b) => a.at - b.at)
    .map((x) => {
      const lane = LANES.find((l) => (laneEnd[l] ?? -100) < x.at - 18) ?? LANES[x.i % LANES.length];
      laneEnd[lane] = x.at;
      return { ...x, lane };
    });
  const lanesUsed = new Set(placed.map((x) => x.lane));
  const above = lanesUsed.has(-2) ? 2 : lanesUsed.has(-1) ? 1 : 0;
  const below = lanesUsed.has(2) ? 2 : lanesUsed.has(1) ? 1 : 0;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Tile icon={Flag} label="Goals planned" value={goals.length} sub="including retirement" />
        <Tile icon={Target} label="Fully funded" value={`${funded} of ${goals.length}`} tone={funded === goals.length ? "good" : undefined} />
        <Tile icon={CalendarBlank} label="Furthest goal" value={String(last)} sub={`${last - new Date().getFullYear()} years away`} />
      </div>

      <Panel>
        <Caption>On the timeline</Caption>
        <div className="relative mx-3 h-1.5 rounded-full bg-muted" style={{ marginTop: 24 + above * 22, marginBottom: 8 + below * 22 }}>
          {placed.map(({ g, i, at, lane }) => (
            <button
              key={g.key}
              type="button"
              onClick={() => goTo(sectionId(g))}
              style={{ ...swatch(i), left: `${at}%` }}
              className="group absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
              title={`${g.name} · ${g.year}`}
            >
              <span className="block h-4 w-4 rounded-full bg-[var(--c)] ring-4 ring-surface transition-transform group-hover:scale-125 dark:bg-[var(--cd)]" />
              <span
                className={cn(
                  "absolute whitespace-nowrap text-[11px] font-semibold text-heading",
                  at > 85 ? "right-0" : at < 15 ? "left-0" : "left-1/2 -translate-x-1/2",
                )}
                style={lane < 0 ? { bottom: 4 + Math.abs(lane) * 20 } : { top: 4 + lane * 20 }}
              >
                {g.raw} <span className="figure text-muted-foreground">{g.year}</span>
              </span>
            </button>
          ))}
        </div>
        <div className="figure mx-3 mt-3 flex justify-between text-[11px] text-muted-foreground">
          <span>{first} · today</span>
          <span>{last}</span>
        </div>
      </Panel>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {goals.map((g, i) => {
          const Icon = KIND_ICON[g.kind];
          return (
            <button
              key={g.key}
              type="button"
              onClick={() => goTo(sectionId(g))}
              className="group flex items-center gap-4 rounded-xl border border-border bg-surface p-4 text-left transition-colors hover:border-blue-200 hover:bg-canvas dark:hover:border-blue-900"
            >
              <Ring pct={g.funded_pct} size={64} stroke={7}>
                <span className="figure text-xs font-semibold text-heading">{g.funded_pct}%</span>
              </Ring>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                  <span style={swatch(i)} className="h-2 w-2 rounded-full bg-[var(--c)] dark:bg-[var(--cd)]" aria-hidden />
                  Priority {g.rank}
                </span>
                <span className="mt-0.5 flex items-start gap-1.5 font-semibold leading-snug text-heading">
                  <Icon size={16} weight="duotone" className="mt-0.5 shrink-0 text-muted-foreground" />
                  <span className="line-clamp-2">{g.name}</span>
                </span>
                <span className="figure mt-0.5 block text-xs text-muted-foreground">
                  {g.target} · {g.year}
                </span>
              </span>
              <CaretRight size={14} className="text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ── One goal ───────────────────────────────────────────────── */
function GoalView({ g }: { g: GoalDetail }) {
  const total = g.sources.reduce((a, s) => a + s.amount, 0) || 1;
  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex flex-wrap items-center gap-6">
          <Ring pct={g.funded_pct}>
            <span className="figure text-xl font-semibold text-heading">{g.funded_pct}%</span>
            <span className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">funded</span>
          </Ring>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-800 dark:bg-blue-950/60 dark:text-blue-200">
                Priority {g.rank}
              </span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                  g.funded_pct >= 100
                    ? "bg-green-50 text-green-800 dark:bg-green-950/50 dark:text-green-300"
                    : "bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300",
                )}
              >
                {statusText(g)}
              </span>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">Money needed in {g.year ?? "—"}</p>
            <p className="figure mt-0.5 text-2xl font-semibold text-heading">{g.target}</p>
          </div>
          <div className="grid w-full grid-cols-2 gap-3 sm:w-auto sm:min-w-[18rem]">
            <Tile icon={CalendarBlank} label="Target year" value={g.year ?? "—"} sub={g.years_away != null ? `in ${g.years_away} years` : null} />
            <Tile icon={Coins} label="SIP today" value={g.sip_today ?? "—"} sub={g.sip_today ? "every month" : "no SIP yet"} />
          </div>
        </div>
      </Panel>

      {g.sources.length ? (
        <Panel>
          <Caption>How it is funded</Caption>
          <div className="mt-4 flex h-3 gap-[2px] overflow-hidden rounded-full" role="img" aria-label="Funding sources">
            {g.sources.map((s, i) => (
              <span
                key={`${s.label}-${i}`}
                style={{ ...swatch(i), width: `${Math.max(2, (s.amount / total) * 100)}%` }}
                className="h-full bg-[var(--c)] first:rounded-l-full last:rounded-r-full dark:bg-[var(--cd)]"
                title={`${s.label}: ${s.value}`}
              />
            ))}
          </div>
          <ul className="mt-3 divide-y divide-border">
            {g.sources.map((s, i) => (
              <li key={`${s.label}-${i}`} className="flex items-center gap-3 py-2.5 text-sm">
                <span style={swatch(i)} className="h-3 w-3 shrink-0 rounded-full bg-[var(--c)] dark:bg-[var(--cd)]" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-heading">{s.label}</span>
                  {s.detail ? <span className="block truncate text-xs text-muted-foreground">{s.detail}</span> : null}
                </span>
                <span className="figure shrink-0 font-semibold text-heading">{s.value}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">Values are what each source is worth by {g.year}.</p>
        </Panel>
      ) : null}

      <Note label="Status">{g.note}</Note>
    </div>
  );
}

/** Deck pages that belong to this goal. */
function goalSlides(g: GoalDetail, goals: GoalDetail[], slides: DeckSlide[]): DeckSlide[] {
  const firstOf = (kind: GoalDetail["kind"]) => goals.find((x) => x.kind === kind)?.key === g.key;
  const norm = (v?: string) => (v ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return slides.filter((s) => {
    if (g.kind === "retirement") return RETIREMENT_SLIDES.includes(s.n);
    if (s.n === 30) return g.kind === "ug" && firstOf("ug");
    if (s.n === 31) return g.kind === "pg" && firstOf("pg");
    if (s.n === 32) return g.kind === "marriage" && firstOf("marriage");
    if (s.n === 27 || s.n === 29) {
      const name = norm(s.t.goal_name ?? s.t.goal4_name);
      return g.kind === "other" && !!name && (name.includes(norm(g.raw)) || norm(g.name).includes(name));
    }
    return false;
  });
}

/** Goals group: a summary, then one section per goal (retirement included), by priority. */
export function GoalSections({ goals, slides }: { goals: GoalDetail[]; slides: DeckSlide[] }) {
  return (
    <>
      <NavSection id="goal-summary" label="Summary" icon={Flag} group="Goals" order={100}>
        <SectionTitle icon={Flag} tone="blue">Goals summary</SectionTitle>
        <GoalsSummary goals={goals} />
        {slides.filter((s) => SUMMARY_SLIDES.includes(s.n)).map((s, k) => <DeckSlideBody key={`${s.n}-${k}`} slide={s} />)}
      </NavSection>
      {goals.map((g, i) => {
        const Icon = KIND_ICON[g.kind];
        return (
          <NavSection key={g.key} id={sectionId(g)} label={g.name} icon={Icon} group="Goals" order={101 + i}>
            <SectionTitle icon={Icon} tone={g.kind === "retirement" ? "green" : "blue"}>{g.name}</SectionTitle>
            <GoalView g={g} />
            {goalSlides(g, goals, slides).map((s, k) => <DeckSlideBody key={`${s.n}-${k}`} slide={s} />)}
          </NavSection>
        );
      })}
    </>
  );
}

