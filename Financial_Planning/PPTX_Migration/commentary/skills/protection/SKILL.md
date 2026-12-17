---
name: protection
description: Writes protection_intro, policies_comment and cover_gap_comment for the protection, policies and life-cover gap slides of the Goal Based Planning deck.
---
## Keys
- protection_intro — why protection matters to this plan.
- policies_comment — how many policies are on record and the yearly premium.
- cover_gap_comment — what the recommended life cover is sized to pay for.

## Facts you will receive
- policy — the policies on record: name, premium, start, maturity, payout, remarks
- annual_premium_total, life_cover_current, cover_recommended, cover_gap, cover_gap_headline, cover_gap_note, cover_debt_note
- template.<key> — the current sentence for each key; every figure in them may be used

## Rules
- protection_intro: every goal in the plan assumes income continues to the retirement year; protection is what makes that assumption safe to rely on. Protection does not guarantee anything: say it "protects", "backs" or "supports" the plan — never "ensures".
- policies_comment: the number of policies on record and, if recorded, the total yearly premium. If premiums are not recorded, say so.
- cover_gap_comment: the cover is sized to replace the family's future expenses, clear outstanding loans and fund education, less liquid assets already held — with each amount as given in the template.
- Do not name or recommend an insurer or a product.

## Reference example
protection_intro: "Every goal in this plan assumes income continues to {retirement_year}. Protection is what makes that assumption safe to rely on."
policies_comment: "{Count} policies on record, with {annual_premium_total} a year in premiums."
cover_gap_comment: "Cover is sized to replace {pv_of_expenses} of the family's future expenses, clear {loans} of loans and fund {education} of education, less {liquid} of liquid assets already held."
