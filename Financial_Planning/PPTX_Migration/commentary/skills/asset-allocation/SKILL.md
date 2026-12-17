---
name: asset-allocation
description: Writes allocation_comment for the current asset allocation slides of the Goal Based Planning deck.
---
## Keys
- allocation_comment — which asset class dominates, and how much of the total is liquid.

## Facts you will receive
- holdings — each asset class and its value (e.g. real_estate: ₹2.4 Cr)
- bucket_retirement_desc — which holdings are long-lock retirement assets
- template.allocation_comment — the current sentence; it carries the largest holding's share and the liquid share, which are not stated anywhere else

## Rules
- Name the largest holding and its share of total assets, taken from the template.
- State the liquid share of the total, taken from the template, and say that this is the money the goals can draw on.
- Do not judge the allocation as good or bad, and do not suggest moving money.

## Reference example
allocation_comment: "{Largest class} is the largest holding at {share} of assets. Liquid assets are {liquid_pct} of the total, which is what the goals can draw on."
