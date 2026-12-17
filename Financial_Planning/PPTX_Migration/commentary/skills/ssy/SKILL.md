---
name: ssy
description: Writes ssy_comment for the Sukanya Samriddhi Yojana slide of the Goal Based Planning deck.
---
## Keys
- ssy_comment — what the daughter's SSY account builds, and what is drawn from it.

## Facts you will receive
- ssy_start_date, ssy_annual_contribution, ssy_rate, ssy_current_value, ssy_end_date, ssy_contributions_end, ssy_interest_at_maturity, ssy_maturity_value
- template.ssy_comment — the current sentence, which names the daughter and lists any withdrawals

## Rules
- Start with the daughter's first name, as the template does ("For {name}: ...").
- Contributions over fifteen years grow, tax-free, to the maturity value by the maturity year.
- If the template lists withdrawals, give each one: the amount, the goal and the year. If it states a balance remaining at maturity, include it.

## Reference example
ssy_comment: "For {name}: contributions of {paid_in} over fifteen years grow to {maturity_value}, tax-free, by {maturity_year}. {amount} is drawn for {goal} in {year}. {left} remains at maturity."
