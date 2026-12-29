# Plan 0008 — LLM-written deck commentary via a deepagents agent with per-section skills

- **Status:** executed (2026-11-14, by Claude Code at the user's explicit request, overriding the CLAUDE.md planner-only role as was done for plan 0007; see "Execution notes")
- **Branch / PR:** `feat/deck-commentary-deepagents-skills` (not created; the working copy is not a git repository)
- **Owner:** Claude Code (planner)

## Execution notes (2026-11-14)
**Rollback.** No git, so there is no commit or branch. The pre-change copies of every edited file are in
`.pre_0008_backup/`: both `requirements.txt` files, `deck.py`, `endpoint.py`, `.env.example`,
`PROJECT_OVERVIEW.md`, and the `pip freeze` of `.venv` before the upgrade. To revert:
1. Copy those files back.
2. Delete `Financial_Planning/PPTX_Migration/commentary/` and the two `test_deck_commentary_*.py` files.
3. Reinstall with `pip install -r requirements.txt`.

**Step 0 (Option B), done in the real `.venv`.**
- `pip check` is clean.
- The pins actually changed: langchain 1.3.1→1.5.0, langchain-core 1.4.0→1.8.0, langgraph 1.2.0→1.2.22,
  langgraph-sdk 0.3.15→0.4.14, tenacity 9.2.1→9.1.4.
- deepagents 0.7.38 was added, with its transitive packages.

**Results**
- **Tests.** `Financial_Planning/tests` 66/66 (27 existing + 39 new). `backend-airtable/tests` 11/11.
  `agent/tests`: 46 pass, plus the same 6 pre-existing failures. vitest: 124 pass, plus **5
  pre-existing failures** in `lib/__tests__/educationTargetYear.test.ts`. That file is pure TypeScript
  (it imports only vitest and `lib/educationTargetYear.ts`, which imports nothing), so it cannot be
  affected by this change. It is the TS mirror of the 6 Python education-duration failures.
- **Acceptance 1, template mode unchanged.** `build_deck` values are identical to the untouched
  `adapt()`. `commentary.json` is `{"mode":"template"}`. The live deck is 27 slides.
- **Acceptance 2, LLM mode, live** (client `recIWXugadGX6wemu`, 21 commentary keys):
  - 4 consecutive decks: 20/21, 20/21, 16/21 and 19/21 keys LLM-written, **75/84 overall (89%)**.
  - Every deck built.
  - No 429s at roughly 3 decks a minute.
  - Every fallback was the guard working: "too long" or "ensure".
- **Acceptance 4, no Azure key.** All 21 keys fall back, with reason
  `agent error: RuntimeError: AZURE_API_KEY / AZURE_API_BASE are not set`, and the values are
  identical to template mode.
- **Acceptance 5, endpoint** (fresh instance on spare port 8101):
  - no `commentary` → 200 `template; llm=0; fallback=0`
  - `"llm"` → 200 `llm; llm=18; fallback=3` in 16 s
  - `"bogus"` → 400
- **Measured cost:** about 18–19k tokens and 15–24 s per LLM deck.

**Deviations from the written steps.** Each was found live and fixed within the plan's design:
1. **`house-style` goes into the system prompt, not into on-demand skills.**
   - Live, the agent read every section skill it needed but **never opened `house-style`**, and
     returned all 21 template sentences verbatim.
   - `agent.system_prompt()` now appends the skill's body. `load_skill_files()` excludes it. The file
     is still the place to edit it.
2. **`house-style` was rewritten** to treat the template as a checklist of points and figures, not
   text to copy.
   - It now says "projected to", never "will grow".
   - It bans filler words and requires zero figures to be said plainly.
3. **`"ensure"` is added to `guard.BANNED`.** Live sentences said "protection *ensures*…" and "the
   structure *ensures* stable income", turning projections into promises. The protection, retirement
   and other-goals skills now name alternative wording.
4. **Each request carries `max_chars` per key**, set to 1.1× the template (minimum 70), under the
   guard's 1.3× limit. Told only "about the template's length", the model overran on about 1 key in 4.
   With the budget, the average is 1.01–1.03× the template.
5. **There is one retry for partial responses.**
   - Live, the model once returned only 2 of 21 items.
   - `rewrite()` now re-asks, once, for just the sections with missing keys, inside the same
     `DECK_COMMENTARY_TIMEOUT` deadline. The first call's answers win.
   - The report gains a `retried` list. Two tests cover this.
6. **The fallback reason includes the exception message** (it never includes facts), so a
   misconfiguration is visible in `commentary.json`.
7. **The `deck.py` CLI loads the repo-root `.env`.** Only the servers did before, so
   `--commentary llm` from the CLI had no Azure credentials.
8. **`DECK_COMMENTARY_TIMEOUT` now bounds the whole step**, the call plus its retry, not a single
   call. The default is 90 s.

**Stack restarted (2026-11-14, at the user's request).** All four services (:3000, :8000, :8001,
:8010) were restarted on the upgraded `.venv`. Post-restart checks:
- The chat agent's Azure startup ping succeeded.
- A live chat turn via `localhost:8000/copilotkit` replied correctly.
- The client list via the Next proxy returns 200.
- **Download PPT** via the dashboard's own route (`/api/financial-plan/ppt`) returns 200 and the same
  23.9 MB deck.
- `:8001/financial-plan/ppt-v2` now returns `X-Deck-Commentary: template; llm=0; fallback=0`,
  confirming the 0008 code is live.

**Design decision kept (2026-11-15): per-section skills read on demand.** The user reviewed the
measured trade-off and chose to keep the current design. The numbers, for whoever revisits it:
- The section skills total about 4.6k tokens, and a typical deck reads 8 of 11.
- Reading them costs an extra model turn: 18.8k tokens for one deck in 2 turns, against an estimated
  12.5k with the needed skills inlined into the prompt in 1 turn.
- Two alternatives were considered and not taken:
  - **(a)** Keep the files per section, but have the code inline only the deck's sections into one
    prompt. This saves about a third of the tokens and removes the skip risk.
  - **(b)** As (a), without deepagents: a plain `with_structured_output` call, about 9–10k tokens per
    deck.
- The risk that remains: the agent decides what to read. It skipped `house-style` once, which is why
  that skill is injected. If LLM-written rates drop, or a section's rules are ignored, check whether
  its skill was read. `debug_deck_agent.py`-style inspection of the tool calls shows this.

**Follow-ups worth their own plans**
- The pre-existing education-duration failures: 6 in Python, 5 in TypeScript.
- Make plan goal-order nondeterminism (see Out of scope).
- Trimming deepagents' unused tools (`task`, `write_file`, `edit_file`, `delete`, `glob`, `grep`;
  about 1.9k tokens per turn, roughly 4k per deck).
- A visual check of long LLM sentences against the slide footer (plan 0007 noted footer contact).
- A UI toggle for the mode.

## Revision 2: what was verified (2026-11-14, by Claude Code in scratch venvs)
All of this was run against the real stack (this repo, `.env`, live Azure `gpt-4o`, live Airtable),
in throwaway venvs outside the repo. The project `.venv` was not modified.

- **Dependency conflict.** Under the current pins (`langchain==1.3.1`, `langchain-core==1.4.0`,
  `langgraph==1.2.0`), the newest deepagents that installs is **0.3.3**. Every version from 0.3.8
  to 0.5.9 fails to resolve. The blocker is a transitive dependency, `langchain-anthropic`: deepagents
  always pulls it in, even for Azure-only use. Latest deepagents (**0.7.38**) needs
  `langchain>=1.5.0` and `langchain-core>=1.8.0`.
- **Option A: current pins + `deepagents==0.3.3`.**
  - Zero existing packages change; it only adds packages.
  - `create_deep_agent` has `skills`, `backend` and `response_format`.
  - The live spike passed.
  - About 10.1k tokens for a 1-section call.
- **Option B: `langchain==1.5.0`, `langchain-core==1.8.0`, `langgraph==1.2.22` + `deepagents==0.7.38`.
  Recommended.**
  - Eight existing packages change: those three plus `langchain-classic` 1.0.7→1.0.8,
    `langchain-text-splitters` 1.1.2→1.1.3, `langgraph-sdk` 0.3.15→0.4.14, `soupsieve` 4.1→4.1.1 and
    `tenacity` 9.2.1→9.1.4.
  - `copilotkit==0.1.90` and `ag-ui-langgraph==0.0.35` are unchanged and compatible; they only need
    `langgraph<2`.
  - `pip check` is clean.
  - The live spike passed at about **5.5k tokens** for a 1-section call (newer deepagents ships a much
    smaller built-in prompt).
- **Regression evidence for Option B:**
  - Test suites are identical to baseline: `Financial_Planning/tests` 27/27, `backend-airtable/tests`
    11/11, and `agent/tests` 46 pass with the **same 6 pre-existing failures** in
    `test_education_target_years.py` (education-duration logic, unrelated). There are no new
    deprecation warnings.
  - **Make plan**, live for client `recIWXugadGX6wemu`: HTTP 200 on both stacks. Every numeric and
    text difference between current and upgraded output **also appears between two runs of the
    current stack**, i.e. it is LLM noise, not the upgrade.
  - **Chat agent**, live AG-UI request: identical event streams (same 14 event types and counts), the
    same `getCurrentDate` tool call, and the same reply.
- **API facts resolved (the old Step 0 b/c/d):**
  - Invoke with `{"messages": [...], "files": {"/skills/<name>/SKILL.md": create_file_data(text)}}`,
    where `create_file_data` comes from `deepagents.backends.utils`.
  - The typed result is `result["structured_response"]`.
  - With the default `StateBackend`, the agent's file tools write only to in-graph state, never to
    disk, so nothing needs disabling. This holds in both versions.
- **Token design change.** One call per *section* would cost about 12 × 5.5k ≈ 66k tokens per deck,
  over the deployment's **50k tokens/min** limit. One call per *deck* was measured instead: with 3
  sections, the agent read all 3 skills in one round (parallel `read_file`) and wrote all keys in
  **6.2k tokens and 2.7 s**. Extrapolated to 12 sections, that is about 9–12k tokens per deck. Steps
  3 and 5 below now use one call per deck.
- **The LLM writes longer than the templates.** All three test sentences came back longer than
  today's template text, so the guard's length rule (Step 2) is load-bearing. Keep it.

## Goal
Let a LangChain **deepagents** agent write the commentary sentences in the 49-slide Goal Based
Planning deck. Each deck section (cash flow, assets, loans, goals, protection, …) gets its own
**skill** (`SKILL.md`), translated from the sentence logic in today's `adapter.py` functions. The
figures stay computed in Python. A guard rejects any LLM sentence that states a number not in the
facts, and the deck falls back to today's template sentence for that token. The default mode stays
`template`, so nothing changes until someone switches the mode on.

## Context & rationale

**How commentary works today.** `Financial_Planning/PPTX_Migration/adapter.py` turns the workflow
`final_state` into `PlanValues` (`schema.py`). Each section function (`_cashflow`, `_assets`,
`_loans`, …) does two jobs at once:
1. It **computes and formats figures**, e.g. `_money(income)` gives `₹1.47 Cr` and `_apportion`
   splits percentages.
2. It **writes the sentences** as f-strings with if/else branches, e.g. `cashflow_comment`
   (`adapter.py:384-393`) or `annuity_comment` (`adapter.py:1060-1068`).

No LLM is involved anywhere in the deck path (`endpoint.py` → `deck.build_deck` → `adapt` →
`populate_pptx.py`).

**What becomes a skill, and what doesn't.**
- Only job 2 moves into skills.
- Job 1 stays in Python, unchanged. An LLM doing financial arithmetic or Indian-number formatting is
  how a client deck ends up with a wrong figure.
- So the honest reading of "convert the current functions into skills" is: *each function's
  sentence rules become a skill, and the function's computed values become that skill's input
  facts.*
- `adapter.py` is **not modified**. Its template sentences remain the fallback, and they are also the
  reference example inside each skill.

**Why deepagents + skills fits this.**
- `create_deep_agent(..., skills=[...])` gives progressive disclosure. The agent sees every skill's
  `name` and `description`, then reads the full `SKILL.md` only for the section it is asked to
  write.
- Instructions for each section live in Markdown that an advisor can edit without touching Python.
- Verified against the deepagents docs (docs.langchain.com/oss/python/deepagents/skills and
  /customization), 2026-11-14:
  - `create_deep_agent(model: str | BaseChatModel, backend=..., skills=[...], response_format=...)`.
  - A skill is a directory containing `SKILL.md` with YAML frontmatter `name` and `description`.
    `name` must match the directory name: lowercase letters, digits and hyphens, at most 64 chars.
  - `skills=` takes **parent** directories, not individual skill directories.
  - `StateBackend` (the default) takes skill files at invoke time via `create_file_data()`.

**Tradeoffs, stated plainly.**
- **Latency:** one agent call per deck adds an estimated 5–15 s to the PPT download (3 sections
  measured at 2.7 s). Today it takes a few seconds.
- **Cost and quota:** the deployment limit is **50,000 tokens/min**. One deck uses an estimated
  9–12k tokens (Option B), so 4 or more decks in the same minute can still hit 429s. Per-token
  fallback (Step 5) keeps that from breaking a deck.
- **Determinism:** the same plan no longer always yields the same wording. Every figure is still
  guarded.

Related overview sections: `PROJECT_OVERVIEW.md` §5.6 (PPT generator), §10 (environment variables).

## Affected files
- `backend/requirements.txt`: **edit** (Option B pin bumps + `deepagents==0.7.38`)
- `agent/requirements.txt`: **edit** (the same three pin bumps; it shares one venv with backend via the root `requirements.txt`, so its pins must match)
- `Financial_Planning/PPTX_Migration/commentary/__init__.py`: **create**
- `Financial_Planning/PPTX_Migration/commentary/sections.py`: **create** (section → tokens → fact builder)
- `Financial_Planning/PPTX_Migration/commentary/guard.py`: **create** (number, length and compliance checks)
- `Financial_Planning/PPTX_Migration/commentary/agent.py`: **create** (deep agent construction and invocation)
- `Financial_Planning/PPTX_Migration/commentary/rewrite.py`: **create** (orchestrates sections, applies results, falls back)
- `Financial_Planning/PPTX_Migration/commentary/skills/<skill-name>/SKILL.md`: **create**, one per row of the Step 4 table, plus `house-style`
- `Financial_Planning/PPTX_Migration/deck.py`: **edit** (call `rewrite` between `adapt` and the populator; add commentary report)
- `Financial_Planning/PPTX_Migration/endpoint.py`: **edit** (optional `commentary` request field; `X-Deck-Commentary` response header)
- `Financial_Planning/tests/test_deck_commentary_guard.py`: **create**
- `Financial_Planning/tests/test_deck_commentary_rewrite.py`: **create**
- `.env.example`: **edit** (new env vars)
- `PROJECT_OVERVIEW.md`: **edit** (§5.6, §10)

Not touched: `adapter.py`, `schema.py`, everything in `FP-PPT-AI-NEW/`, the Next.js route
`app/api/financial-plan/ppt/route.ts`, and the planning workflow.

## Implementation steps

### Step 0 — Dependency pins (already verified; see Revision 2)
1. Make these edits, keeping both requirements files identical on these three lines:
   - `backend/requirements.txt`: `langgraph==1.2.0` → `langgraph==1.2.22`,
     `langchain==1.3.1` → `langchain==1.5.0`, `langchain-core==1.4.0` → `langchain-core==1.8.0`,
     and add `deepagents==0.7.38`.
   - `agent/requirements.txt`: the same three changes. Do **not** add deepagents here.
   - Leave `langchain-openai==1.2.1`, `copilotkit==0.1.90` and `ag-ui-langgraph==0.0.35` unchanged.
2. Run `.venv/Scripts/python.exe -m pip install -r requirements.txt`, then `pip check`. It must
   print "No broken requirements found."
3. Run the three Python suites and compare with the Revision 2 baseline:
   - `Financial_Planning/tests`: 27 pass
   - `backend-airtable/tests`: 11 pass
   - `agent/tests`: 46 pass, with exactly the same 6 pre-existing failures in
     `test_education_target_years.py`
   - Any other failure means **stop and report back**.
4. **If the user picks Option A instead:** skip the three pin bumps and add only
   `deepagents==0.3.3` to `backend/requirements.txt`. Every later step is the same; 0.3.3 has the
   same `create_deep_agent(skills=, backend=, response_format=)` API. Expect about 2× the tokens per
   call.
5. Do the pin bumps as **their own commit**, before any commentary code, so they can be reverted on
   their own.

### Step 1 — `commentary/sections.py`: what each section writes and what it may cite
Define a frozen dataclass:

```python
@dataclass(frozen=True)
class Section:
    skill: str                      # skill directory name, e.g. "cashflow-health"
    tokens: tuple[str, ...]         # scalar commentary tokens this section owns
    row_fields: tuple[tuple[str, str], ...] = ()   # (list_key, field), e.g. ("loan", "comment")
```

Then define `SECTIONS: tuple[Section, ...]`, exactly matching the table in Step 4.

Add `build_facts(section, final_state, values: dict, review_on) -> dict`. It returns:

```python
{
  "figures": {...},     # see below
  "rows": {...},        # list_key -> list of row dicts, commentary fields removed,
                        # plus "count": len(rows) for each list
  "template": {...},    # token (or "loan[0].comment") -> the current template sentence
}
```

- **`figures`** = every scalar value the section's adapter function returned, minus the commentary
  tokens. Get it by calling the same private adapter function again. These are pure, so calling
  them twice is safe:
  - `_cashflow(fs, review_on)`, `_assets(fs)`, `_goals_section(fs, review_on)`, `_fds(fs)`
  - `_education(fs, "ug")` and `_education(fs, "pg")`
  - `_marriage(fs, review_on)`, `_ssy(fs, review_on)`, `_retirement(fs, review_on)`
  - `_protection(fs, review_on)[0]` and `_schemes(fs, review_on)[0]`
  - `_loans(fs, review_on)` and `_misc_goals(fs, review_on)["goals"]` return rows; put those
    under `rows`
  - Import them from `..adapter`; the leading underscore is fine inside the package.
- **`template`** = the commentary values already in `values` (the adapter output). This is the
  fallback, and its numbers are allowed in the output.
- Include only keys whose value is not `None`.
- If a section's commentary tokens are all absent from `values` (e.g. no FDs, so no
  `fd_comment`), `build_facts` returns `None` and the section is skipped.

### Step 2 — `commentary/guard.py`: no number the facts don't say
`check(text: str, facts: dict, template_text: str) -> str | None` returns `None` when the text
passes, otherwise a short reason string. A sentence passes only if **all** of these hold:

1. **Numbers are grounded.**
   - Extract every numeric mention from `text` with one regex that captures, as whole tokens:
     - rupee amounts (`₹1.47 Cr`, `₹3.8 L`, `₹2,20,000`, `₹4,805`)
     - percentages (`12%`, `7.1%`)
     - bare numbers (`2041`, `85`, `3`)
   - Normalise each one: strip spaces and commas, lowercase `cr`/`l`.
   - Build the allowed set by running the same extraction over `json.dumps(facts,
     ensure_ascii=False)`.
   - Every mention in `text` must be in the allowed set. The model may only repeat figures,
     already formatted. It may not compute new ones, e.g. adding two amounts.
2. **Length.** `len(text) <= max(int(1.3 * len(template_text)), 80)`. This protects the layout;
   the plan 0007 notes say long comments already touch the footer.
3. **Plain text only.** No newline, no `[[`, `{{`, `*`, `#` or backticks.
4. **Compliance.** Case-insensitively, the text contains none of: `guarantee`, `assured`,
   `risk-free`, `risk free`, `will definitely`, `sure to`, `best fund`, `buy `, `sell `.
   - Exception: `sell` is allowed only if `template_text` contains it. `retirement_summary_2`
     says "a decision to sell".
   - Keep the list in a module constant `BANNED`.

### Step 3 — `commentary/agent.py`: build the deep agent once
- **Model.** `AzureChatOpenAI` configured from **`AZURE_API_*`**:
  - `api_key=AZURE_API_KEY`, `azure_endpoint=AZURE_API_BASE`, `api_version=AZURE_API_VERSION`,
    `azure_deployment=AZURE_DEPLOYMENT_NAME`, `temperature=0.2`, `timeout=45`, `max_retries=2`
  - Use the same env set as `Financial_Planning/Nodes/agentic_nodes.py`, since this is the
    planning/deck stack (AGENTS.md "Dual Azure env naming").
  - Do **not** import `agentic_nodes`; construct the client locally.
- **Structured output:**

  ```python
  class CommentaryItem(BaseModel):
      key: str     # a token name, or "loan[0].comment" style for row fields
      text: str
  class DeckCommentary(BaseModel):
      items: list[CommentaryItem]
  ```
- **`get_agent()`**, cached with `functools.lru_cache(maxsize=1)`:

  ```python
  create_deep_agent(
      model=<the AzureChatOpenAI>,
      system_prompt=SYSTEM_PROMPT,
      skills=["/skills/"],
      response_format=DeckCommentary,
      # backend: default StateBackend. Skill files arrive per invoke in "files";
      # the agent's file tools write only to in-graph state, never to disk (verified).
  )
  ```
- **`SYSTEM_PROMPT`**:
  > You write short commentary sentences for slides in a client's financial plan. First read the
  > `house-style` skill. Then, for each section in the request, read that section's skill before
  > writing its keys. Use only that section's facts. Copy every figure exactly as written there;
  > never calculate, round or convert a number. Return one item per key requested, nothing else.
- **`load_skill_files() -> dict`**, cached. It reads every `skills/*/SKILL.md` from disk next to
  this module and returns `{"/skills/<name>/SKILL.md": create_file_data(text), ...}`, with
  `create_file_data` from `deepagents.backends.utils`.
- **`write_deck(requests: dict[str, dict]) -> dict[str, str]`**, **one call per deck**:
  - `requests` is `{skill_name: {"keys": [...], "facts": {...}}}` for every non-skipped section.
  - It invokes the agent once:

    ```python
    get_agent().invoke(
        {"messages": [{"role": "user", "content": "Write every key below. " + json.dumps({"sections": requests}, ensure_ascii=False)}],
         "files": load_skill_files()},
        config={"recursion_limit": 40},
    )
    ```
  - It returns `{item.key: item.text for item in result["structured_response"].items}`.
  - Section keys are unique across sections, since they are token names, so a flat dict is safe.

### Step 4 — The skills: one per section, translated from the adapter functions
Create `commentary/skills/house-style/SKILL.md` with the frontmatter and body below.

```markdown
---
name: house-style
description: Voice, format and limits that apply to every deck commentary sentence. Read before any section skill.
---
- Audience: the client, addressed as "you" only where the template already does; otherwise neutral third person about the plan.
- One or two sentences. Plain, factual, warm, no hype. Indian English. No exclamation marks.
- Figures: copy them exactly as they appear in the facts (₹1.47 Cr, ₹3.8 L, ₹2,20,000, 12%). Never compute, round, convert or total a number. If a sentence needs a number that is not in the facts, write the sentence without it.
- Never promise outcomes. Never say guaranteed, assured, risk-free, sure to. Never recommend a specific fund, stock or product.
- Keep each sentence no longer than the template example for that key. The slide has a fixed text box.
- Say nothing the facts do not support. When unsure, stay close to the template sentence.
```

For each row in the table below, create `commentary/skills/<skill>/SKILL.md` with:
- **Frontmatter:** `name: <skill>` and a `description` of the form "Writes <tokens> for the <slides>
  slide(s) of the Goal Based Planning deck."
- **Body, four headings in this order:**
  1. `## Keys`: each key it writes, with one line on what that sentence is for.
  2. `## Facts you will receive`: the figure names from that function's returned dict, and what
     each means.
  3. `## Rules`: the function's if/else sentence branches, translated one-to-one into bullet
     rules. Example: "If `monthly_surplus` is Nil and commitments exceed income, say by how much,
     using the deficit figure given." Translation only; add no new advice.
  4. `## Reference example`: the current f-string, with its placeholders shown as `{name}`.

| skill | adapter source (read the sentence code here) | tokens / row fields |
|---|---|---|
| `cashflow-health` | `_cashflow`, `adapter.py:352-409` | `cashflow_comment`, `health_summary` |
| `asset-allocation` | `_assets`, `adapter.py:459-491` | `allocation_comment` |
| `loans` | `_loans`, `adapter.py:505-540` | row field `loan[i].comment` |
| `goals-funding` | `_goals_section`, `adapter.py:545-692` | `goals_section_intro`, `goals_funding_intro`, `investment_allocation_comment`, `sip_comment`, `freed_cashflow_comment`, `ladder_comment` |
| `protection` | `_protection`, `adapter.py:715-786` | `protection_intro`, `policies_comment`, `cover_gap_comment` |
| `fixed-deposits` | `_fds`, `adapter.py:791-805` | `fd_comment` |
| `education` | `_education`, `adapter.py:855-893` | `ug_comment`, `pg_comment` |
| `marriage` | `_marriage`, `adapter.py:898-938` | `marriage_intro`, `marriage_comment` |
| `ssy` | `_ssy`, `adapter.py:943-980` | `ssy_comment` |
| `retirement` | `_retirement`, `adapter.py:985-1070` | `retirement_section_intro`, `retirement_summary_1`, `retirement_summary_2`, `annuity_comment` |
| `pf-ppf-nps` | `_schemes`, `adapter.py:1085-1169` | `pf_comment`, `ppf_comment`, `nps_comment` |
| `other-goals` | `_misc_goals`, `adapter.py:1177-1210` | row fields `goals[i].intro`, `goals[i].comment` |

**Deliberately left as template only (not in any skill):**
- Short labels and notes: `cover_gap_note`, `cover_debt_note`, `emi_note`, `*_value_note`,
  `*_description`.
- Table remarks: `policy`/`fd` `remarks`.
- Education row `note` values (status phrases from `_goal_status`).

These are labels, not commentary. Rewording them adds risk and no value.

Here is the `cashflow-health` skill written out fully, as the pattern to follow for the others:

```markdown
---
name: cashflow-health
description: Writes cashflow_comment and health_summary for the cash-flow and financial-health slides of the Goal Based Planning deck.
---
## Keys
- cashflow_comment — where the month's income goes, and what is left or missing.
- health_summary — one-line read of the financial health score and what drives it.

## Facts you will receive
- gross_monthly_income_short, monthly_expenses, monthly_surplus ("Nil" when nothing is left)
- expenses_pct, emis_pct, savings_pct — shares of income
- emi_note — which loans the EMIs belong to ("no loans" when none)
- health_score, emergency_reserve
- template.cashflow_comment, template.health_summary — the current sentences; any figure in them may be used

## Rules
- cashflow_comment: start from total monthly income, then name each outflow that is present: household expenses, EMIs (only if there are loans), existing SIPs (only if any), goal SIPs (or say nothing goes to goal SIPs yet).
- If there is a surplus, end by saying how much is left unallocated each month. If commitments exceed income, end by saying by how much, using the figure given. If it balances exactly, say nothing about surplus.
- health_summary: tone word from the score — strong (75% and above), stable (55–74%), under strain (below 55%). Mention the savings share, the EMI share and how many months of outgoings liquid assets cover.

## Reference example
cashflow_comment: "Of {gross_monthly_income_short} coming in each month, {expenses} to household expenses, {emis} to EMIs, {existing} to existing SIPs and {new_sips} to goal SIPs. {monthly_surplus} a month is left unallocated."
health_summary: "Your financial health is {tone}, with a score of {health_score}. {savings_pct} of income goes to goal SIPs, EMIs take {emis_pct}, and liquid assets cover {emergency_reserve} of outgoings."
```

### Step 5 — `commentary/rewrite.py`: apply results with per-token fallback
`rewrite(values: dict, final_state: dict, review_on) -> tuple[dict, dict]` returns
`(new_values, report)`.

1. Copy `values` with `copy.deepcopy`.
2. For each `Section` in `SECTIONS`, call `build_facts`; skip the section if it returns `None`.
   The keys requested are:
   - its scalar `tokens` that exist in `values`
   - plus `"<list>[<i>].<field>"` for every row index in `values[list]` whose `field` is not
     `None`
3. Collect all sections into one `requests` dict and make **one** `agent.write_deck(requests)`
   call. Run it on a single-worker `concurrent.futures.ThreadPoolExecutor`, with a timeout of
   `float(os.getenv("DECK_COMMENTARY_TIMEOUT", "90"))` seconds via `future.result(timeout=...)`.
   - If the call raises or times out, every key falls back, with reason `"agent error: <Type>"` or
     `"timeout"`.
4. For each requested key, take the LLM text and run
   `guard.check(text, facts_of_its_section, template_text)`. Always check against **that key's own
   section facts**, not the whole request, so a figure from one section cannot be cited in another.
   - If it passes, write it into `new_values` (a scalar, or the row field).
   - If it fails, or the key is missing from the response, **keep the template text** and record
     the reason.
5. Ignore any returned key that was not requested, and record it as `"unrequested"`.
6. The report is shaped like this:

   ```python
   {"mode": "llm",
    "llm": [<keys written by LLM>],
    "fallback": {<key>: <reason>}}
   ```
7. Log each fallback at `INFO` with key and reason. Never log the facts; they contain client
   financial data.
8. Never raise. Even if `get_agent()` itself fails, e.g. missing Azure env, return the original
   values with every key under `"fallback"` and reason `"agent unavailable: <ExceptionType>"`.

### Step 6 — `deck.py`: hook it in
- In `build_deck`, add a keyword parameter `commentary: str | None = None`.
- Resolve the mode as `mode = (commentary or os.getenv("DECK_COMMENTARY_MODE", "template")).lower()`.
  An unknown value raises `ValueError` (the endpoint maps that to 400).
- Change the values line to:

  ```python
  plan = adapt(final_state, review_on=review_on, advisor=advisor)
  values = plan.to_values()
  commentary_report = {"mode": "template"}
  if mode == "llm":
      from .commentary.rewrite import rewrite      # lazy: template mode never imports deepagents
      values, commentary_report = rewrite(values, final_state, review_on or date.today())
      values = PlanValues(**values).to_values()    # re-validate against the token manifest
  ```

  Import `PlanValues` from `.schema` and `date` from `datetime`.
- Add a field `commentary: dict` to the `Deck` dataclass and fill it with `commentary_report`.
- In the CLI `main()`:
  - add `--commentary {template,llm}` and pass it through
  - also write `commentary.json` next to `values.json`

### Step 7 — `endpoint.py`: opt-in per request
- Add `commentary: str | None = None` to `PptV2Request`.
- Pass `commentary=req.commentary` to `build_deck`.
- Add the response header:
  `X-Deck-Commentary: <mode>; llm=<n>; fallback=<m>`
- Make no other change. The Next route keeps sending no `commentary` field, so the env default
  decides.

### Step 8 — `.env.example`
Add under the "Armstrong financial planning workflow" block:

```
# Deck commentary: "template" (default, deterministic) or "llm" (deepagents + skills, uses AZURE_API_*)
DECK_COMMENTARY_MODE=template
# DECK_COMMENTARY_TIMEOUT=90
```

### Step 9 — `PROJECT_OVERVIEW.md`
- **§5.6:** add a short subsection, "LLM commentary (optional)". It covers the mode switch, the
  skills directory, the guard, the per-token fallback, and that figures are never LLM-generated.
- **§10:** add the two new env vars.
- Update the dependency or version list wherever the overview states langchain or langgraph
  versions.

## Contract / interface changes
- `POST /financial-plan/ppt-v2` (:8001) has an optional body field, `commentary: "template" | "llm"`.
  An invalid value returns 400.
- New response header: `X-Deck-Commentary`.
- `build_deck(...)` has a new keyword `commentary`, and `Deck` has a new field `commentary`.
- Values contract: unchanged. Output is re-validated against `PlanValues` and the token manifest.
- No new routes, no workflow node changes, no frontend changes.

## Env / ports touched
- New: `DECK_COMMENTARY_MODE`, `DECK_COMMENTARY_TIMEOUT`.
- Uses `AZURE_API_*` (not `AZURE_OPENAI_*`).
- Port :8001 only.

## Acceptance criteria & how to verify
1. **Template mode is unchanged.** With `DECK_COMMENTARY_MODE` unset, the deck must be
   byte-for-byte identical in values. To check:
   - Run Make plan in the app and save the `/financial-plan/run` response's `workflow_state` to
     `state.json`.
   - Run `python -m Financial_Planning.PPTX_Migration.deck state.json -o out_t --no-pdf`.
   - `values.json` must equal the same command's output on the pre-change code.
   - `commentary.json` must be `{"mode": "template"}`.
2. **LLM mode works.** Run `... --commentary llm -o out_l --no-pdf`. All of the following must
   hold:
   - It exits 0.
   - `commentary.json` lists most keys under `"llm"`.
   - Every `fallback` entry has a reason.
   - The PPTX opens, and no `[[` or `{{` survives (the populator's strict mode already enforces
     this).
3. **The guard works on real output.** For every key in `commentary.json["llm"]`, every
   number/₹/% in the sentence appears in that section's facts. The tests below cover the
   mechanics, and a manual spot-check on one deck covers the wording.
4. **It degrades gracefully.**
   - Blank `AZURE_API_KEY` in a shell and run LLM mode. The deck still builds, every key falls
     back with `agent unavailable`, and `values.json` matches the template run.
5. **The endpoint works.**
   - `curl -s -D - -o deck.pptx -X POST localhost:8001/financial-plan/ppt-v2 -H "Content-Type: application/json" -d @body.json`
     with `"commentary":"llm"` returns 200 and an `X-Deck-Commentary: llm; ...` header.
   - With `"commentary":"bogus"`, the same call returns 400.
6. **The dashboard still works.** The "Download PPT" button still works with the env default of
   `template`.

## Tests
Add the two files below to `Financial_Planning/tests/` (pytest, same style as the existing tests
there). Run them with `python -m pytest Financial_Planning/tests -q` from the repo root.

**`test_deck_commentary_guard.py`**, pure, with no LLM. Each of these is a test case:
- A grounded sentence passes.
- `₹1.5 Cr`, when only `₹1.47 Cr` is in the facts, fails as ungrounded.
- A computed total not in the facts fails.
- A year not in the facts fails.
- An over-length sentence fails.
- A newline or `[[` fails.
- Each `BANNED` word fails.
- `sell` passes when the template contains it.

**`test_deck_commentary_rewrite.py`.** Patch `commentary.agent.write_deck` with fakes; no
network. Use a small hand-built `values` dict and `final_state`, enough for `_cashflow` and
`_loans`. Cover these cases:
- **Good output:** the fake returns valid text, and the values are replaced.
- **Hallucinated number:** that key keeps the template text, and its reason starts with
  `ungrounded`.
- **Cross-section figure:** a cashflow sentence citing a loan figure fails, because each key is
  checked against its own section's facts only.
- **Missing key:** that key falls back.
- **Unrequested key:** it is ignored.
- **Raising call:** the fake raises, and every key falls back, with the result equal to the input.
- **Timeout:** the fake sleeps past `DECK_COMMENTARY_TIMEOUT` (patched to 0.1 s), and every key
  falls back with reason `timeout`.
- **Unavailable agent:** `get_agent` raises, and everything falls back.
- **Row fields:** `loan[1].comment` is written to the right row.

Also run the existing suites, `npm test` and `npm run test:agent`, to confirm nothing else broke.

## Risks & rollback
- **The pin upgrade (Option B)** touches the chat agent's stack too. It was verified (Revision 2),
  but it lands as its own commit (Step 0.5) so it can be reverted alone. Re-run the live chat check
  after merging.
- **Token quota (50k TPM):** heavy use, 4 or more decks in a minute, causes 429s or timeouts. Those
  fall back to template text, so the deck never fails because of the LLM.
- **The guard is too strict,** so many fallbacks: tune the regex or normalisation. Never loosen it
  to allow ungrounded numbers.
- **Tone drift:** fix it in the `SKILL.md` files. No code change is needed.
- **Data leaving the process:** client figures already go to the same Azure deployment for the
  plan's risk and goal nodes, so this adds no new data destination. Logs must not include facts
  (Step 5).
- **Rollback:**
  - Set `DECK_COMMENTARY_MODE=template`, which is already the default.
  - To remove fully, revert the branch. `adapter.py` is untouched, so template output is exactly
    today's.

## Out of scope
- Any change to figures, formatting, section gating or `adapter.py` / `schema.py`.
- The template-only labels listed in Step 4.
- Commentary for sections the adapter does not fill today (`cover_classification_comment`,
  `cover_suggestion_comment`, `suggestions_comment`, `legacy_*`, `outcomes_comment`,
  `equity_comment`, `takeaway_*`, `action_*`). Generating text for slides the workflow has no data
  for would be invention. That needs its own plan, with data first.
- A frontend toggle for the mode. This needs a later, small plan if wanted.
- Caching commentary between downloads, and streaming progress to the UI.
- Subagents. One agent with skills is enough; subagents would multiply token use against a 50k TPM
  limit.
- The 6 pre-existing failures in `agent/tests/test_education_target_years.py`
  (`resolve_duration('MBBS', 99)` returns 99, expected 5). They need a separate plan.
- Goal-order nondeterminism in Make plan. Two runs for the same client reorder goals, and so change
  funding and `target_year`, because of the LLM `goal_prioritization` node. It is a real issue, but
  a separate plan.
- The local port-8000 clash (see the handoff note). It is environment, not code.

## Docs to update
- `PROJECT_OVERVIEW.md`: §5.6 (new "LLM commentary (optional)" subsection) and §10 (the three env vars). Covered by Step 9.
- `.env.example`: Step 8.
