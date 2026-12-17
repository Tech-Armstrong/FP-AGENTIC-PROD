---
name: retirement
description: Writes retirement_section_intro, retirement_summary_1, retirement_summary_2 and annuity_comment for the retirement slides of the Goal Based Planning deck.
---
## Keys
- retirement_section_intro — opens the retirement section.
- retirement_summary_1 — the corpus needed against the corpus the plan builds.
- retirement_summary_2 — how much of it is liquid at retirement, and how it is structured.
- annuity_comment — whether the corpus can pay the wanted monthly income from its yield.

## Facts you will receive
- years_to_retirement, retirement_monthly_expense, rental_income, annuity_required, inflation_rate
- corpus_required, corpus_projected
- corpus_now, corpus_later, corpus_breakup — each retirement asset's projected value
- template.<key> — the current sentence for each key; every figure in them may be used

## Rules
- retirement_section_intro: years of accumulation against years of drawdown; each retirement asset is projected to the retirement year on its own terms, then consolidated.
- retirement_summary_1: retiring at the stated age needs a corpus of about the required amount, to fund the monthly income, inflated at the stated rate, to the stated age. The plan builds the projected amount — then either the gap, or how far above the requirement it is, exactly as the template says.
- retirement_summary_2: how much is liquid and drawable at retirement; the rest arrives later or depends on a decision to sell; a core-and-satellite structure keeps the essential income in stable assets. Say the structure "keeps" or "holds" income in stable assets — never "ensures" it.
- annuity_comment: if the template says the corpus can pay the income from yield alone, say so and give the most it could support. If it says the corpus falls short, give what yield alone pays, the monthly shortfall against what is wanted, and that the gap comes from drawing down principal or a larger corpus.

## Reference example
retirement_section_intro: "{years} years of accumulation against {drawdown} years of drawdown. Each retirement asset is projected to {retirement_year} on its own terms, then consolidated."
retirement_summary_1: "On these assumptions, retiring at {age} needs a corpus of about {required} to fund {annuity} a month, inflated at {inflation}, to age {life}. The plan builds {projected}, leaving a gap of {gap}."
retirement_summary_2: "{liquid} of it is liquid and drawable at {age}; the rest arrives later or depends on a decision to sell. A core-and-satellite structure keeps the essential income in stable assets."
annuity_comment: "The corpus can pay {annuity} a month from its yield alone, without drawing down principal; it could support up to {max} a month."
