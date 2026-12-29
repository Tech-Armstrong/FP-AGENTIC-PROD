# Plan 0009 — Fix "goal4_src4_* have no value" on goals with exactly 3 funding sources

- **Status:** executed (2026-11-14, by Claude Code at the user's request: "just fix it")
- **Branch / PR:** `fix/wide-goal-slide-source-padding` (not created; the working copy is not a git repository)
- **Owner:** Claude Code (planner)

## Execution notes
- **Change:** `adapter._misc_goals` was edited exactly as in Step 1. A new test file,
  `Financial_Planning/tests/test_misc_goal_source_padding.py`, holds 5 tests: 1, 2, 3 and 4 sources
  give 2, 2, 4 and 4 rows with blank padding, plus a check that `populate_pptx.goal_tokens("goal4", …)`
  now emits `goal4_src4_*`.
- **Tests:** `Financial_Planning/tests` 71/71.
- **End-to-end:**
  - Ritesh Kumar's real Make plan state, with Vacation given a third funding source in the workflow
    state, now builds a 31-slide deck through the strict renderer: 4 source rows, 1 blank.
  - The same input failed before the fix with the reported `goal4_src4_*` error.
  - The dashboard route `POST /api/financial-plan/ppt` returns 200 for it after restarting :8001.

## Goal
Download PPT fails with `3 token(s) have no value: goal4_src4_label / goal4_src4_terms /
goal4_src4_value (page 20)` whenever an "other" goal (vacation, car, plot…) has exactly three funding
sources. The adapter should pad the goal's sources to the row count of the slide it will land on.

## Context & rationale
Reported 2026-11-14 for client **Ritesh Kumar** (`reckydHWKYrYb3zf1`).

**Reproduced** with his real deck values: the Vacation goal was given a third source and the rendered
output failed with the identical error. A fresh Make plan for him happened to fund Vacation from only
2 sources, and that deck built fine. Make plan's funding varies between runs (see plan 0008 "Out of
scope"), which is why the error appears for some runs and not others.

**Mechanism:**
- `populate_pptx.plan_slides` puts each goal on one of two layouts:
  - **narrow**, slide 27, prefix `goal_`, with `GOAL_ROWS = 2` source rows
  - **wide**, slide 29, prefix `goal4_`, with **4** source rows
- A goal goes on the wide slide when `len(sources) > GOAL_ROWS`.
- In strict mode (no `--allow-missing`), every token on the slide must have a value.
- `adapter._misc_goals` (`adapter.py:1190-1197`) caps sources at 4 with `_fit(..., 4)`, but pads blank
  rows only up to **2**. The results by number of sources:
  - 1 or 2 sources: the narrow slide, padded to 2. OK.
  - **3 sources: the wide slide, with row 4 unfilled. This is the failure.**
  - 4 sources: the wide slide, full. OK.
  - 5 or more: `_fit` folds them into 4. OK.

Blank rows (`""`) are the existing house approach for unused slots: the narrow goal slide already does
it, and so do the education panels (`pptx_derive.py:155-162`).

This was not introduced by plan 0008. Plan 0008 does not touch `adapter.py`, and template-mode values
were verified byte-identical before and after it.

## Affected files
- `Financial_Planning/PPTX_Migration/adapter.py`: **edit** (`_misc_goals` padding)
- `Financial_Planning/tests/test_misc_goal_source_padding.py`: **create**

## Implementation steps
1. In `adapter.py`, `_misc_goals`, replace the padding block:

   ```python
   # The two-row stencil draws both rows; a goal with one source leaves
   # the second blank rather than unfilled.
   while len(sources) < 2:
       sources.append({"label": "", "terms": "", "value": ""})
   ```

   with:

   ```python
   # Each stencil draws all of its rows: the narrow goal slide two, the
   # wide one (used when a goal has more than two sources) four. Spare rows
   # are left blank rather than unfilled, or strict rendering rejects the deck.
   slots = 2 if len(sources) <= 2 else 4
   while len(sources) < slots:
       sources.append({"label": "", "terms": "", "value": ""})
   ```

   The 2 and 4 must stay in step with `GOAL_ROWS` and the wide stencil in
   `FP-PPT-AI-NEW/placeholder_template_package/populate_pptx.py`. Do not import from there; the
   package runs as a subprocess.
2. Do not change `populate_pptx.py`, the template, or any other function.

## Contract / interface changes
None. A goal with 3 sources now carries a 4th, blank source row in `values["goals"][i]["sources"]`.

## Env / ports touched
None. The fix is live on :8001 only after that server restarts.

## Acceptance criteria & how to verify
1. **Unit:** the new test passes for a goal with exactly 3 sources (4 rows, the last blank) and for
   1, 2 and 4 sources (2, 2 and 4 rows, unchanged).
2. **Render:** take a real values file with one goal edited to 3 sources and run it through
   `populate_pptx.py` without `--allow-missing`. It must build, where it failed before.
3. **Regression:** `python -m pytest Financial_Planning/tests -q` is all green. The deck for the plan
   0008 reference client (`recIWXugadGX6wemu`) builds with unchanged values.

## Tests
Create `Financial_Planning/tests/test_misc_goal_source_padding.py`. Build a minimal `final_state` with
one vacation goal whose `funded_from` has N SIP / lumpsum / freed sources, for N = 1, 2, 3 and 4. Call
`adapter._misc_goals` and assert:
- the `len(sources)` values are [2, 2, 4, 4]
- the padded rows are all-blank
- no non-blank row is altered

## Risks & rollback
- The 3-source wide slide now shows one empty row. This matches how the narrow slide and the
  education panels already look with spare rows.
- Rollback: revert the one-line change.

## Out of scope
- Hiding unused rows instead of blanking them, which needs layout work in `pptx_layout.py`.
- Make plan funding nondeterminism.

## Docs to update
None. No architecture change.
