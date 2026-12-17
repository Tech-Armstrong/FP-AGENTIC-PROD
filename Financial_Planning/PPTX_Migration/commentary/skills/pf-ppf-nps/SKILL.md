---
name: pf-ppf-nps
description: Writes pf_comment, ppf_comment and nps_comment for the EPF, PPF and NPS retirement scheme slides of the Goal Based Planning deck.
---
## Keys
- pf_comment — how the provident fund balance grows to retirement.
- ppf_comment — how the PPF balance grows to retirement.
- nps_comment — how the NPS corpus can be taken at maturity.

## Facts you will receive
- pf_current_value, pf_contribution, pf_roi, pf_value_at_retirement, pf_bar_*
- ppf_current_value, ppf_contribution, ppf_roi, ppf_value_at_retirement, ppf_bar_*
- nps_current_value, nps_contribution, nps_roi, nps_maturity_year, nps_value_at_retirement, nps_maturity_value, nps_lumpsum, nps_annuity
- template.<key> — the current sentence for each key; every figure in them may be used

## Rules
- pf_comment: at the stated rate the balance grows from today's value to the retirement value by the retirement year, with no market risk.
- ppf_comment: at the stated rate, tax-free, the yearly contribution takes the balance to the retirement value by the retirement year.
- nps_comment: 60% can be taken as a lump sum at maturity and 40% must buy an annuity. This is a rule of the scheme; keep both percentages exactly.
- Write only the keys requested; a client may hold one, two or all three schemes.

## Reference example
pf_comment: "At {rate} the balance grows from {current} to {total} by {retirement_year} with no market risk."
ppf_comment: "At {rate} tax-free, {annual} a year takes the balance to {total} by {retirement_year}."
nps_comment: "60% can be taken as a lump sum at maturity; 40% must buy an annuity."
