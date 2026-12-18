---
name: loans
description: Writes the comment for each loan slide (loan[i].comment) of the Goal Based Planning deck.
---
## Keys
- loan[i].comment — one per loan: what the recommended prepayment schedule does to this loan, or why none is recommended,
  and, for a loan still running at retirement, that what is left then is paid off from the loan-closure fund.

## Facts you will receive
For each key you get only that loan's row:
- name, type — the loan
- outstanding, emi, rate — balance, monthly EMI and interest rate
- closing_year — when it closes on the current EMI; new_closing_year — when it closes with the plan
- prepay_amount — lump sum prepaid now ("Nil" if none). For a loan paid off at retirement with no other prepayment, it
  is that payoff with its month, e.g. "₹1,97,665 in Dec 2039"; new_closing_year is then the retirement year
- prepayment_schedule — the dated prepayments, e.g. "₹2.0 L now; ₹1.5 L in Mar 2027 + 2 more" ("Nil" if none)
- emi_topup — always "Nil": the plan makes discrete prepayments, never a monthly EMI top-up. Do not mention a top-up.
- interest_saved, years_saved, interest_outstanding
- template.loan[i].comment — the current sentence; its figures, strategy and reason may be used. It already states
  the strategy (prepayment that shortens the loan, prepayment that cuts the EMI, or no prepayment) and, when no
  prepayment is recommended, the reason in brackets. For a loan still running at retirement it also says that the
  balance left then is paid off from the loan-closure fund.

## Rules
- Prepayment that closes the loan earlier (template says "closes the loan in"): say at what rate, the prepayment_schedule, the new closing year instead of the old one, and the interest saved.
- Prepayment that reduces the EMI (template says "cuts the EMI from"): say at what rate, the prepayment_schedule, the EMI before and after, and the interest saved. Do not claim an earlier closing year.
- No prepayment (prepayment_schedule is "Nil"): say no prepayment is recommended now, keep the template's reason, and say the loan runs to its closing year on the current EMI and is reviewed monthly.
- Paid off at retirement (template mentions "the loan-closure fund" and says "still owed in"): say no prepayment is recommended now with the template's reason, then that the amount still owed in the retirement month is paid off from the loan-closure fund when the client retires, so no EMI runs into retirement. Use the template's amount and month. Do not say the loan runs to its original closing year.
- Prepayment plus a balance at retirement (template ends "Any balance left at retirement is paid off from the loan-closure fund."): follow the prepayment rule above and keep that closing point.
- Never claim a guaranteed return or a guaranteed saving; investment returns are assumptions.
- Write about this loan only. Never cite another loan's figures.

## Reference example
Closes earlier: "At {rate}, prepaying {prepayment_schedule} closes the loan in {new_closing_year} instead of {closing_year}, saving {interest_saved} of interest."
Cuts the EMI: "At {rate}, prepaying {prepayment_schedule} cuts the EMI from {emi} to {revised_emi} and saves {interest_saved} of interest."
Without: "No prepayment is recommended now ({reason}); the loan runs to {closing_year} on the current EMI and is reviewed monthly."
Paid off at retirement: "No prepayment is recommended now ({reason}). The {amount} still owed in {month year}, when you retire, is paid off from the loan-closure fund, so no EMI runs into retirement."
