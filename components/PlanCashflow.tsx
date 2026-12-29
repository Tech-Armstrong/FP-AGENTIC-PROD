"use client";

import { useId, useState, type CSSProperties, type ReactNode } from "react";
import {
  ArrowsSplit,
  Bank,
  CoinVertical,
  Flag,
  GraduationCap,
  HandCoins,
  Path,
  Rocket,
  Table,
  TreeStructure,
  type Icon,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { SectionTitle } from "./ui/SectionHeading";
import { NavSection } from "./ui/SectionNavigator";
import { SlidingTabs } from "./ui/SlidingTabs";
import { Caption, Panel, inr, short } from "./ui/PlanBits";
import { DeckSlideBody, type DeckSlide } from "./DeckSlides";

type EventKind = "start" | "loan" | "redirect" | "goal" | "retire";
type JourneyYear = {
  year: number;
  age?: number | null;
  retired?: boolean;
  income: number;
  expenses?: number | null;
  emis?: number | null;
  sips?: number | null;
  surplus?: number | null;
  events: { kind: EventKind; text: string; sub?: string | null }[];
};

/** Year-by-year cash flow to retirement, as POST /financial-plan/deck-preview returns it (`journey`). */
export type JourneyPreview = { start: number; retirement_year: number; years: JourneyYear[] };

/** Deck pages the Cashflow sections draw (13 SIPs, 14 freed cash flows, 39 the ladder). */
export const CASHFLOW_SLIDES = new Set([13, 14, 39]);

/* Event colours: categorical slots (dataviz default palette, light / dark), fixed per kind. */
const KIND: Record<EventKind, { light: string; dark: string; icon: Icon; label: string; weight: number }> = {
  start: { light: "#257de0", dark: "#338ced", icon: Flag, label: "Plan starts", weight: 1 },
  loan: { light: "#f47230", dark: "#e76624", icon: Bank, label: "Loan closes", weight: 3 },
  redirect: { light: "#00b894", dark: "#00a888", icon: ArrowsSplit, label: "Instalment redirected", weight: 2 },
  goal: { light: "#ee7fac", dark: "#e24d8b", icon: GraduationCap, label: "Goal paid out", weight: 4 },
  retire: { light: "#008a17", dark: "#0aac23", icon: Rocket, label: "Retirement", weight: 5 },
};
const kindVars = (k: EventKind) => ({ "--c": KIND[k].light, "--cd": KIND[k].dark }) as CSSProperties;

/* Monthly split colours: expenses, EMIs, SIPs, free cash. */
const SPLIT = [
  { key: "expenses", label: "Expenses", cls: "bg-navy-700 dark:bg-blue-200" },
  { key: "emis", label: "EMIs", cls: "bg-[#f47230] dark:bg-[#e76624]" },
  { key: "sips", label: "SIPs", cls: "bg-[#257de0] dark:bg-[#338ced]" },
  { key: "surplus", label: "Free to invest", cls: "bg-[#00b894] dark:bg-[#00a888]" },
] as const;

const lead = (y: JourneyYear) =>
  y.events.length ? [...y.events].sort((a, b) => KIND[b.kind].weight - KIND[a.kind].weight)[0] : null;

function shortText(e: JourneyYear["events"][number]) {
  if (e.kind === "redirect") return `${e.text.split(" / month")[0]} redirected`;
  if (e.kind === "goal") return e.text.replace(" — ", " · ");
  return e.text;
}

function clip(t: string, n = 22) {
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

function MonthSplit({ y }: { y: JourneyYear }) {
  if (y.retired) return null;
  const total = y.income || 1;
  return (
    <>
      <div className="mt-2 flex h-2 gap-[2px] overflow-hidden rounded-full">
        {SPLIT.map((s) => {
          const v = Math.max(0, Number(y[s.key] ?? 0));
          return v ? <span key={s.key} className={cn("h-full first:rounded-l-full last:rounded-r-full", s.cls)} style={{ width: `${(v / total) * 100}%` }} /> : null;
        })}
      </div>
      <dl className="mt-2 space-y-0.5">
        {SPLIT.map((s) => (
          <div key={s.key} className="flex items-center justify-between gap-4">
            <dt className="flex items-center gap-1.5 text-muted-foreground">
              <span className={cn("h-2 w-2 rounded-full", s.cls)} aria-hidden />
              {s.label}
            </dt>
            <dd className="figure font-medium text-heading">{inr(y[s.key] ?? 0)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/* ── The snake ──────────────────────────────────────────────── */
function Snake({ j }: { j: JourneyPreview }) {
  const gid = useId().replace(/:/g, "");
  const [hover, setHover] = useState<number | null>(null);
  const n = j.years.length;
  const perRow = n <= 7 ? n : n <= 18 ? 6 : 7;
  const rows = Math.ceil(n / perRow);
  const W = 1000;
  const padX = 112;
  const top = 64;
  const gap = 206;
  const R = gap / 2;
  const H = top + (rows - 1) * gap + 140;
  const step = perRow > 1 ? (W - padX * 2) / (perRow - 1) : 0;

  const pts = j.years.map((_, i) => {
    const r = Math.floor(i / perRow);
    const c = i % perRow;
    const col = r % 2 ? perRow - 1 - c : c;
    return { x: perRow > 1 ? padX + col * step : W / 2, y: top + r * gap, r };
  });
  const d = pts
    .map((p, i) => {
      if (!i) return `M${p.x},${p.y}`;
      const prev = pts[i - 1];
      if (prev.r === p.r) return `L${p.x},${p.y}`;
      const side = prev.r % 2 ? -1 : 1;
      const k = R * 1.33 * side;
      return `C${prev.x + k},${prev.y} ${p.x + k},${p.y} ${p.x},${p.y}`;
    })
    .join(" ");

  const h = hover != null ? j.years[hover] : null;
  const hp = hover != null ? pts[hover] : null;

  return (
    <div className="relative" onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full overflow-visible" role="img" aria-label="Cash flow year by year to retirement">
        <defs>
          <linearGradient id={`snake-${gid}`} x1="0" y1="0" x2="0" y2={H} gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#257de0" />
            <stop offset="55%" stopColor="#00b894" />
            <stop offset="100%" stopColor="#008a17" />
          </linearGradient>
        </defs>
        {/* track, then the coloured road drawing itself along it */}
        <path d={d} fill="none" strokeWidth={22} strokeLinecap="round" strokeLinejoin="round" className="stroke-muted" />
        <path d={d} fill="none" strokeWidth={22} strokeLinecap="round" strokeLinejoin="round" stroke={`url(#snake-${gid})`} opacity={0.14} />
        <path
          d={d}
          pathLength={1}
          fill="none"
          strokeWidth={5}
          strokeLinecap="round"
          strokeLinejoin="round"
          stroke={`url(#snake-${gid})`}
          className="snake-draw"
        />
        <path d={d} fill="none" strokeWidth={1.5} strokeDasharray="2 10" strokeLinecap="round" className="stroke-surface" opacity={0.9} />

        {j.years.map((y, i) => {
          const p = pts[i];
          const e = lead(y);
          const delay = { animationDelay: `${250 + i * (1300 / n)}ms` } as CSSProperties;
          const big = e?.kind === "retire";
          const rad = big ? 22 : e ? 17 : 7;
          const IconCmp = e ? KIND[e.kind].icon : null;
          const on = hover === i;
          return (
            <g key={y.year} onMouseEnter={() => setHover(i)} className="cursor-default">
              <circle cx={p.x} cy={p.y} r={34} fill="transparent" />
              {big ? (
                <circle cx={p.x} cy={p.y} r={rad} style={kindVars("retire")} className="snake-pulse fill-[var(--c)] dark:fill-[var(--cd)]" />
              ) : null}
              <g className="snake-stop" style={delay}>
                {e ? (
                  <>
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={rad + (on ? 3 : 0)}
                      style={kindVars(e.kind)}
                      className="fill-[var(--c)] stroke-surface transition-[r] duration-200 dark:fill-[var(--cd)]"
                      strokeWidth={4}
                    />
                    {IconCmp ? (
                      <IconCmp x={p.x - rad * 0.55} y={p.y - rad * 0.55} width={rad * 1.1} height={rad * 1.1} weight="bold" color="#fff" />
                    ) : null}
                  </>
                ) : (
                  <circle cx={p.x} cy={p.y} r={on ? 9 : 7} strokeWidth={3} className="fill-surface stroke-ink-300 transition-[r] duration-200 dark:stroke-ink-500" />
                )}
                <text x={p.x} y={p.y + rad + 24} textAnchor="middle" className="figure fill-heading text-[17px] font-semibold">
                  {y.year}
                </text>
                {y.age != null ? (
                  <text x={p.x} y={p.y + rad + 42} textAnchor="middle" className="fill-muted-foreground text-[13px]">
                    age {y.age}
                  </text>
                ) : null}
                {e ? (
                  <>
                    <text x={p.x} y={p.y + rad + 64} textAnchor="middle" className="fill-heading text-[14px] font-semibold">
                      {clip(shortText(e))}
                    </text>
                    <text x={p.x} y={p.y + rad + 81} textAnchor="middle" className="fill-muted-foreground text-[12.5px]">
                      {clip(y.events.length > 1 ? `+${y.events.length - 1} more` : (e.sub ?? ""), 26)}
                    </text>
                  </>
                ) : null}
              </g>
            </g>
          );
        })}
      </svg>

      {h && hp ? (
        <div
          className="chart-tip-enter pointer-events-none absolute z-10 w-60 rounded-xl border border-border bg-surface px-3.5 py-3 text-xs shadow-elevation-sm"
          style={{
            left: `${(hp.x / W) * 100}%`,
            top: `${(hp.y / H) * 100}%`,
            transform: `translate(${hp.x > W * 0.72 ? "calc(-100% + 24px)" : hp.x < W * 0.28 ? "-24px" : "-50%"}, calc(-100% - 30px))`,
          }}
        >
          <p className="flex items-baseline justify-between">
            <span className="figure text-sm font-semibold text-heading">{h.year}</span>
            {h.age != null ? <span className="text-muted-foreground">age {h.age}</span> : null}
          </p>
          <p className="mt-1 text-muted-foreground">
            {h.retired ? "Retirement income" : "Income"} <span className="figure font-semibold text-heading">{inr(h.income)}</span> a month
          </p>
          <MonthSplit y={h} />
          {h.events.length ? (
            <ul className="mt-2.5 space-y-1.5 border-t border-border pt-2.5">
              {h.events.map((e, k) => (
                <li key={k} className="flex gap-2">
                  <span style={kindVars(e.kind)} className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[var(--c)] dark:bg-[var(--cd)]" aria-hidden />
                  <span>
                    <span className="font-medium text-heading">{e.text}</span>
                    {e.sub ? <span className="block text-muted-foreground">{e.sub}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function JourneyTable({ j }: { j: JourneyPreview }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="bg-canvas text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          <tr>
            <th className="px-4 py-2.5 text-left">Year</th>
            <th className="px-3 py-2.5 text-right">Income</th>
            <th className="px-3 py-2.5 text-right">Expenses</th>
            <th className="px-3 py-2.5 text-right">EMIs</th>
            <th className="px-3 py-2.5 text-right">SIPs</th>
            <th className="px-3 py-2.5 text-right">Free to invest</th>
            <th className="px-4 py-2.5 text-left">What changes</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {j.years.map((y) => (
            <tr key={y.year} className={cn(y.events.length ? "bg-surface" : "bg-surface/60", y.retired && "bg-green-50/60 dark:bg-green-950/20")}>
              <td className="whitespace-nowrap px-4 py-2.5">
                <span className="figure font-semibold text-heading">{y.year}</span>
                {y.age != null ? <span className="ml-1.5 text-xs text-muted-foreground">age {y.age}</span> : null}
              </td>
              <td className="figure px-3 py-2.5 text-right text-body">{inr(y.income)}</td>
              <td className="figure px-3 py-2.5 text-right text-body">{y.expenses == null ? "—" : inr(y.expenses)}</td>
              <td className="figure px-3 py-2.5 text-right text-body">{y.emis == null ? "—" : y.emis ? inr(y.emis) : "—"}</td>
              <td className="figure px-3 py-2.5 text-right text-body">{y.sips == null ? "—" : inr(y.sips)}</td>
              <td className="figure px-3 py-2.5 text-right font-semibold text-green-700 dark:text-green-300">
                {y.surplus == null ? "—" : inr(y.surplus)}
              </td>
              <td className="px-4 py-2.5">
                <div className="flex flex-wrap gap-1.5">
                  {y.events.map((e, k) => (
                    <span key={k} style={kindVars(e.kind)} className="inline-flex items-center gap-1.5 rounded-full bg-canvas px-2 py-0.5 text-xs text-heading ring-1 ring-inset ring-border">
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--c)] dark:bg-[var(--cd)]" aria-hidden />
                      {e.text}
                    </span>
                  ))}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const VIEWS = ["Journey", "Table"] as const;

function JourneyView({ j }: { j: JourneyPreview }) {
  const [view, setView] = useState<(typeof VIEWS)[number]>("Journey");
  const working = j.years.filter((y) => !y.retired);
  const first = working[0];
  const peak = working.reduce((a, y) => ((y.surplus ?? 0) > (a.surplus ?? 0) ? y : a), first);
  const emiEnd = working.find((y) => !y.emis)?.year;
  const retire = j.years.find((y) => y.retired);
  const kinds = (Object.keys(KIND) as EventKind[]).filter((k) => j.years.some((y) => y.events.some((e) => e.kind === k)));

  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          {first ? (
            <span className="text-muted-foreground">
              Free to invest <span className="figure font-semibold text-heading">{inr(first.surplus)}</span> today
              {peak && peak !== first ? (
                <>
                  {" "}→ <span className="figure font-semibold text-green-700 dark:text-green-300">{inr(peak.surplus)}</span> by {peak.year}
                </>
              ) : null}
            </span>
          ) : null}
          {emiEnd && first?.emis ? (
            <span className="text-muted-foreground">
              EMI-free from <span className="figure font-semibold text-heading">{emiEnd}</span>
            </span>
          ) : null}
          {retire ? (
            <span className="text-muted-foreground">
              Retires <span className="figure font-semibold text-heading">{retire.year}</span>
              {retire.income ? <> · {short(retire.income)} a month</> : null}
            </span>
          ) : null}
        </div>
        <SlidingTabs
          tabs={VIEWS}
          active={view}
          onChange={setView}
          className="inline-flex gap-1 rounded-lg bg-canvas p-1 ring-1 ring-inset ring-border"
          indicatorClassName="rounded-md"
          tabClassName="rounded-md px-3 py-1.5 text-xs font-semibold"
          renderTab={(t) => (
            <span className="flex items-center gap-1.5">
              {t === "Journey" ? <Path size={14} weight="duotone" /> : <Table size={14} weight="duotone" />}
              {t}
            </span>
          )}
        />
      </div>

      <div key={view} className="tab-panel-enter mt-5" style={{ "--tab-shift": view === "Table" ? "14px" : "-14px" } as CSSProperties}>
        {view === "Journey" ? (
          <>
            <Snake j={j} />
            <div className="mt-2 flex flex-wrap justify-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
              {kinds.map((k) => (
                <span key={k} className="flex items-center gap-1.5">
                  <span style={kindVars(k)} className="h-2.5 w-2.5 rounded-full bg-[var(--c)] dark:bg-[var(--cd)]" aria-hidden />
                  {KIND[k].label}
                </span>
              ))}
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full border-2 border-ink-300 dark:border-ink-500" aria-hidden />
                No change
              </span>
            </div>
            <p className="mt-3 text-center text-xs text-muted-foreground">Hover a year for that year&apos;s monthly split. Figures are monthly, in today&apos;s rupees.</p>
          </>
        ) : (
          <JourneyTable j={j} />
        )}
      </div>
    </Panel>
  );
}

/** Cashflow group: the year-by-year journey (with a table view), SIP allocation, then freed EMIs. */
export function CashflowSections({ j, slides, thisMonth }: { j: JourneyPreview; slides: DeckSlide[]; thisMonth?: ReactNode }) {
  const sip = slides.find((s) => s.n === 13);
  const freed = slides.filter((s) => s.n === 14);
  const ladder = slides.find((s) => s.n === 39);
  return (
    <>
      <NavSection id="cash-journey" label="Cash-flow journey" icon={TreeStructure} group="Cashflow" order={140}>
        <SectionTitle icon={TreeStructure} tone="green">Cash-flow journey</SectionTitle>
        <JourneyView j={j} />
        {thisMonth ? (
          <div className="mt-7">
            <Caption className="mb-3">This month</Caption>
            {thisMonth}
          </div>
        ) : null}
      </NavSection>
      {sip ? (
        <NavSection id="cash-sip" label="SIP allocation" icon={CoinVertical} group="Cashflow" order={141}>
          <SectionTitle icon={CoinVertical} tone="green">SIP allocation</SectionTitle>
          <DeckSlideBody slide={sip} bare />
        </NavSection>
      ) : null}
      {freed.length || ladder ? (
        <NavSection id="cash-freed" label="Freed EMIs" icon={HandCoins} group="Cashflow" order={142}>
          <SectionTitle icon={HandCoins} tone="green">Freed EMIs</SectionTitle>
          {freed.map((s, k) => <DeckSlideBody key={k} slide={s} bare />)}
          {ladder ? <DeckSlideBody slide={ladder} title="Where the freed money goes" /> : null}
        </NavSection>
      ) : null}
    </>
  );
}

