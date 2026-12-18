---
name: other-goals
description: Writes the intro and comment for each other-goal slide (goals[i].intro, goals[i].comment), such as a vacation, a car or a plot, in the Goal Based Planning deck.
---
## Keys
- goals[i].intro — this goal's funding status.
- goals[i].comment — one practical point on how this goal is funded; for a loan-closure goal, what it pays off.

## Facts you will receive
For each key you get only that goal's row:
- name, year, cost_today, inflation, years_left, future_cost
- sources — funding sources: label, terms, value
- corpus, margin — what the plan builds, and how far above or short of the target it is
- redirect_label, redirect_to — where the instalment goes once the goal is met
- template.goals[i].<field> — the current sentence

## Rules
- goals[i].intro: the goal's status exactly as the template gives it — fully funded on these assumptions, an amount still to be funded, or postponed by a number of years to a given year so it can be fully funded.
- goals[i].comment: fund this goal only from its own instalments, so the education and retirement pots stay intact. Keep that advice; reword only. Say the pots "stay intact" or are "left untouched" — never "ensures".
- Loan-closure goal (name starts "Loan Closure"): its future_cost is the balance still owed on that loan at retirement, not today's outstanding amount; cost_today and inflation are "—". goals[i].comment says it pays off that amount on that loan when the client retires in its year, so no EMI runs into retirement. Do not use the "own instalments" advice for it, and never call the amount the full loan.
- Write about this goal only. Never cite another goal's figures.

## Reference example
intro: "Fully funded on these assumptions." / "{gap} is still to be funded." / "Postponed {n} years to {year} so it can be fully funded."
comment: "Fund this goal only from its own instalments, so the education and retirement pots stay intact."
Loan-closure comment: "Pays off the {future_cost} still owed on the {loan} when you retire in {year}, so no EMI runs into retirement."
