---
name: cashflow-health
description: Writes cashflow_comment and health_summary for the cash-flow and financial-health slides of the Goal Based Planning deck.
---
## Keys
- cashflow_comment — where the month's income goes, and what is left over or missing.
- health_summary — a one-line reading of the financial health score and what drives it.

## Facts you will receive
- gross_monthly_income, gross_monthly_income_short — total monthly income (salary plus other income)
- monthly_expenses — household expenses excluding EMIs
- expenses_pct, emis_pct, savings_pct — shares of income going to expenses, EMIs and SIPs
- prepayment_pct — share of income reserved for loan prepayments, on top of the EMIs
- emi_note — which loans the EMIs belong to ("no loans" when there are none)
- monthly_surplus — what is left each month ("Nil" when nothing is left)
- emergency_reserve — how many months of outgoings liquid assets cover
- health_score — the score, 0–100%
- template.cashflow_comment, template.health_summary — the current sentences; every figure in them may be used

## Rules
- cashflow_comment: start from total monthly income. Then name each outflow that is present, in this order: household expenses; EMIs (only if there are loans); existing SIPs (only if the template mentions them); goal SIPs (or say nothing goes to goal SIPs yet).
- If there is a surplus, end by saying how much is left unallocated each month. If commitments exceed income, end by saying by how much, using the figure in the template. If it balances exactly, say nothing about a surplus.
- health_summary: the tone word follows the score — "strong" at 75% and above, "stable" from 55% to 74%, "under strain" below 55%. Mention the savings share, the EMI share and how many months of outgoings liquid assets cover.
- **No income recorded** (gross_monthly_income is "Nil"): there are no shares of income, so never mention percentages of income. cashflow_comment says no monthly income is recorded and lists the monthly outgoings that exist. health_summary says the score rests on liquid assets and how many months of outgoings they cover, and mentions EMIs only if there are any. Do not speculate about where the money comes from.

## Reference example
cashflow_comment: "Of {gross_monthly_income_short} coming in each month, {expenses} to household expenses, {emis} to EMIs, {existing_sips} to existing SIPs and {goal_sips} to goal SIPs. {monthly_surplus} a month is left unallocated."
health_summary: "Your financial health is {tone}, with a score of {health_score}. {savings_pct} of income goes to goal SIPs, EMIs take {emis_pct}, and liquid assets cover {emergency_reserve} of outgoings."
