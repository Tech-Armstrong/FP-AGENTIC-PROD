---
name: goals-funding
description: Writes the goals section intros and the investment allocation, SIP, freed cash flow and ladder comments for the goals slides of the Goal Based Planning deck.
---
## Keys
- goals_section_intro — opens the goals section: how many goals, over how many years, against what is already committed.
- goals_funding_intro — opens the goal-by-goal funding slides.
- investment_allocation_comment — what goes into new SIPs today, and what carries the rest.
- sip_comment — the largest monthly instalment, or that no new SIP is needed.
- freed_cashflow_comment — how freed instalments are re-tagged to retirement, or that none come free.
- ladder_comment — the message of the retirement-SIP ladder.

## Facts you will receive
- roadmap — each goal's year, name and amount at goal year
- ia — investment allocation rows: asset, current, allocated, monthly, goals funded
- sip — today's instalment per goal (largest first)
- freed — instalments that come free: year, event, amount
- monthly_savings, retirement_sip_today, retirement_sip_final, new_saving_required, ladder_headline
- template.<key> — the current sentence for each key; every figure in them may be used

## Rules
- goals_section_intro: state the number of goals, the span in years to the last goal, and the monthly amount already committed to them; mention that every instalment that comes free along the way is mapped in too.
- goals_funding_intro: state the number of goals, that they are shown in the order the money is needed, and that each slide gives the target in its due year and the sources that meet it.
- investment_allocation_comment: the monthly amount going into new SIPs today; if the template mentions SIPs already running, include that amount; then say freed EMIs and existing holdings carry the rest.
- sip_comment: if there are instalments, name the largest one and the goal it goes to. If the template says no new SIP is needed, say that existing holdings fund the goals.
- freed_cashflow_comment: if instalments come free, say each one is re-tagged to retirement the month it is freed, lifting the retirement SIP from today's amount to the final amount by the year given. If none come free, say the retirement SIP stays level.
- ladder_comment: if instalments come free, make the point that nothing asks the family to spend less — every step is money already leaving as an EMI or goal contribution, redirected when freed. If none come free, say there is nothing to re-tag before retirement.

## Reference example
goals_section_intro: "{Count} goals over {span} years, mapped against the {committed} a month already committed to them and every instalment that comes free along the way."
goals_funding_intro: "{Count} goals, in the order the money is needed. Each slide states the target in the year it falls due, and the sources that meet it."
investment_allocation_comment: "{new_sips} a month goes into new SIPs today, on top of {existing} in SIPs already running; freed EMIs and existing holdings carry the rest."
sip_comment: "The largest instalment is {amount} towards {goal}."
freed_cashflow_comment: "Each instalment is re-tagged to retirement the month it is freed, lifting the retirement SIP from {today} to {final} by {year}."
ladder_comment: "Nothing here asks the family to spend less. Each step is money already leaving the account as an EMI or a goal contribution, redirected on the day it is freed."
