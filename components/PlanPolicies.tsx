"use client";

import {
  Coins,
  FirstAidKit,
  Heartbeat,
  Scroll,
  ShieldCheck,
  ShieldWarning,
  TrendUp,
  Umbrella,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { SectionTitle } from "./ui/SectionHeading";
import { NavSection } from "./ui/SectionNavigator";
import { Caption, Panel, Tile } from "./ui/PlanBits";
import { DeckSlideBody, type DeckSlide } from "./DeckSlides";

type PolicyKey = "life" | "health" | "ulip" | "endowment";

/** Policies as POST /financial-plan/deck-preview returns them (`policies`). */
export type PoliciesPreview = {
  life_cover?: string | null;
  health_cover?: string | null;
  annual_premiums?: string | null;
  cover_needed?: string | null;
  cover_gap?: string | null;
  gap_amount: number;
  need_parts: { label: string; value: string; sign: 1 | -1 }[];
  categories: {
    key: PolicyKey;
    label: string;
    items: { name: string; cover?: string | null; facts: { label: string; value: string }[] }[];
  }[];
};

/** Deck pages drawn in the Policies summary. */
const SUMMARY_SLIDES = [15, 17, 19, 43];
/** Deck pages the Policies sections draw or replace (16 = the policy table, 18 = the cover gap). */
export const POLICY_SLIDES = new Set([...SUMMARY_SLIDES, 16, 18]);

const ICONS = { life: Umbrella, health: FirstAidKit, ulip: TrendUp, endowment: Scroll };
const BLURB: Record<PolicyKey, string> = {
  life: "Pays the family if the earning member dies during the policy term.",
  health: "Pays hospital bills, so a medical emergency does not drain the goal savings.",
  ulip: "Insurance and market investment in one policy; returns depend on the funds chosen.",
  endowment: "Traditional savings-plus-cover policy with a fixed maturity payout.",
};

function PolicySummary({ p }: { p: PoliciesPreview }) {
  const gap = p.gap_amount > 0;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Tile icon={Umbrella} label="Life cover" value={p.life_cover ?? "None"} tone={p.life_cover ? undefined : "bad"} />
        <Tile icon={Heartbeat} label="Health cover" value={p.health_cover ?? "None"} tone={p.health_cover ? undefined : "bad"} />
        <Tile icon={Coins} label="Premiums a year" value={p.annual_premiums ?? "—"} sub={p.annual_premiums ? "ULIPs and endowments" : "none recorded"} />
      </div>

      {p.cover_needed ? (
        <div
          className={cn(
            "rounded-xl border p-5",
            gap
              ? "border-amber-100 bg-amber-50/60 dark:border-amber-900 dark:bg-amber-950/25"
              : "border-green-100 bg-green-50/60 dark:border-green-900 dark:bg-green-950/25",
          )}
        >
          <div className="flex items-start gap-3">
            <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white", gap ? "bg-amber-500" : "bg-green-600")}>
              {gap ? <ShieldWarning size={19} weight="duotone" /> : <ShieldCheck size={19} weight="duotone" />}
            </span>
            <div className="min-w-0">
              <Caption>Life cover gap</Caption>
              <p className="mt-0.5 font-display text-lg font-semibold text-heading">
                {gap ? `${p.cover_gap} more life cover is needed` : "Existing cover meets the need"}
              </p>
              <p className="mt-1 text-sm text-body">
                The family needs {p.cover_needed} of cover in total{p.life_cover ? `, against ${p.life_cover} today` : ", and has none today"}.
              </p>
            </div>
          </div>
          {p.need_parts.length ? (
            <div className="mt-5 rounded-lg bg-surface/80 p-4 ring-1 ring-inset ring-border">
              <Caption className="text-[10px]">How the need adds up</Caption>
              <ul className="mt-2 space-y-1.5 text-sm">
                {p.need_parts.map((r) => (
                  <li key={r.label} className="flex items-center justify-between gap-4">
                    <span className="text-body">{r.label}</span>
                    <span className={cn("figure font-medium", r.sign < 0 ? "text-green-700 dark:text-green-300" : "text-heading")}>
                      {r.sign < 0 ? "−" : "+"} {r.value}
                    </span>
                  </li>
                ))}
                <li className="mt-2 flex items-center justify-between gap-4 border-t border-border pt-2 font-semibold">
                  <span className="text-heading">Additional cover needed</span>
                  <span className="figure text-heading">{p.cover_gap}</span>
                </li>
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function PolicyCategory({ c }: { c: PoliciesPreview["categories"][number] }) {
  const Icon = ICONS[c.key];
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{BLURB[c.key]}</p>
      <div className="grid gap-4 lg:grid-cols-2">
        {c.items.map((it, i) => (
          <Panel key={`${it.name}-${i}`}>
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                <Icon size={19} weight="duotone" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-heading">{it.name}</p>
                {it.cover ? (
                  <p className="figure mt-1 text-xl font-semibold text-heading">
                    {it.cover} <span className="text-xs font-medium text-muted-foreground">cover</span>
                  </p>
                ) : null}
              </div>
            </div>
            {it.facts.length ? (
              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border pt-4 text-sm">
                {it.facts.map((f) => (
                  <div key={f.label}>
                    <dt className="text-xs text-muted-foreground">{f.label}</dt>
                    <dd className="figure mt-0.5 font-medium text-heading">{f.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </Panel>
        ))}
      </div>
    </div>
  );
}

/** Policies group: a cover summary, then one section per kind of policy the client holds. */
export function PolicySections({ p, slides }: { p: PoliciesPreview; slides: DeckSlide[] }) {
  return (
    <>
      <NavSection id="policy-summary" label="Summary" icon={ShieldCheck} group="Policies" order={150}>
        <SectionTitle icon={ShieldCheck} tone="blue">Protection summary</SectionTitle>
        <PolicySummary p={p} />
        {slides.filter((s) => SUMMARY_SLIDES.includes(s.n)).map((s, k) => <DeckSlideBody key={`${s.n}-${k}`} slide={s} />)}
      </NavSection>
      {p.categories.map((c, i) => (
        <NavSection key={c.key} id={`policy-${c.key}`} label={c.label} icon={ICONS[c.key]} group="Policies" order={151 + i}>
          <SectionTitle icon={ICONS[c.key]} tone="blue">{c.label}</SectionTitle>
          <PolicyCategory c={c} />
        </NavSection>
      ))}
    </>
  );
}
