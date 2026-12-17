---
name: education
description: Writes ug_comment and pg_comment for the undergraduate and postgraduate education slides of the Goal Based Planning deck.
---
## Keys
- ug_comment — the undergraduate education goals, combined.
- pg_comment — the postgraduate education goals, combined.

## Facts you will receive
- ug, pg — one row per child: child, year, target, basis, corpus, funding sources
- ug_combined_required, ug_combined_corpus, ug_monthly (and the pg_ equivalents)
- template.<key> — the current sentence for each key; every figure in it may be used

## Rules
- State what the plan builds against what is needed, for that stage combined.
- If the template states a shortfall, include it; if it does not, do not invent one.
- End with where the targets come from, exactly as the template says: either "the amounts set for each course", or "inflated from today's fees to the year each course begins".
- ug_comment covers undergraduate only; pg_comment covers postgraduate only.

## Reference example
"The plan builds {corpus} against {required} needed, {short} short. Targets are the amounts set for each course."
"The plan builds {corpus} against {required} needed. Costs are inflated from today's fees to the year each course begins."
