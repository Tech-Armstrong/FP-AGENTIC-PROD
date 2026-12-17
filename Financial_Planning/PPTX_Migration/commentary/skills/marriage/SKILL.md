---
name: marriage
description: Writes marriage_intro and marriage_comment for the children's marriage goal slide of the Goal Based Planning deck.
---
## Keys
- marriage_intro — frames the marriage goal and its funding status.
- marriage_comment — one practical point on keeping this corpus safe.

## Facts you will receive
- marriage_year, marriage_cost_today, marriage_inflation, marriage_years_left, marriage_future_cost
- marriage_src1_label … marriage_src3_value — funding sources
- marriage_corpus, marriage_margin, marriage_contributions_end
- template.<key> — the current sentence for each key

## Rules
- marriage_intro: one combined goal for the family, then its status exactly as the template gives it: fully funded, an amount still to be funded, or postponed to a year.
- marriage_comment: keep this corpus in a separate folio from the retirement pot so it is not drawn down by accident. Keep that advice; reword only.

## Reference example
marriage_intro: "One combined goal for the family. {status}"
marriage_comment: "Keep this corpus in a separate folio from the retirement pot, so it is not drawn down by accident."
