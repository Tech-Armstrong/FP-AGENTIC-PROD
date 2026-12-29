"""Which commentary each deck section owns, and the facts it may cite.

A section's facts are what its adapter function returned (figures already
formatted by the adapter, e.g. '₹1.47 Cr') plus the current template sentence
for each key. The model rewords; it never receives raw numbers to compute with.
"""

from __future__ import annotations

from dataclasses import dataclass

from .. import adapter


@dataclass(frozen=True)
class Section:
    skill: str                                   # skills/<skill>/SKILL.md
    tokens: tuple[str, ...] = ()                 # scalar commentary tokens
    row_fields: tuple[tuple[str, str], ...] = ()  # (list_key, field), e.g. ("loan", "comment")


SECTIONS: tuple[Section, ...] = (
    Section("cashflow-health", tokens=("cashflow_comment", "health_summary")),
    Section("asset-allocation", tokens=("allocation_comment",)),
    Section("loans", row_fields=(("loan", "comment"),)),
    Section("goals-funding", tokens=("goals_section_intro", "goals_funding_intro", "investment_allocation_comment",
                                     "sip_comment", "freed_cashflow_comment", "ladder_comment")),
    Section("protection", tokens=("protection_intro", "policies_comment", "cover_gap_comment")),
    Section("fixed-deposits", tokens=("fd_comment",)),
    Section("education", tokens=("ug_comment", "pg_comment")),
    Section("ssy", tokens=("ssy_comment",)),
    Section("retirement", tokens=("retirement_section_intro", "retirement_summary_1",
                                  "retirement_summary_2", "annuity_comment")),
    Section("pf-ppf-nps", tokens=("pf_comment", "ppf_comment", "nps_comment")),
    Section("marriage", row_fields=(("goals", "intro"), ("goals", "comment"))),
    Section("other-goals", row_fields=(("goals", "intro"), ("goals", "comment"))),
)

# Every commentary field any section owns; stripped from the facts so the
# model sees each sentence once, under "template".
_COMMENT_FIELDS = {t for s in SECTIONS for t in s.tokens} | {f for s in SECTIONS for _, f in s.row_fields}


def _section_output(skill: str, fs: dict, review_on) -> dict:
    """The adapter function's own output for this section (pure; safe to call again)."""
    if skill == "cashflow-health":
        return adapter._cashflow(fs, review_on)
    if skill == "asset-allocation":
        return adapter._assets(fs)
    if skill == "goals-funding":
        return adapter._goals_section(fs, review_on)
    if skill == "protection":
        return adapter._protection(fs, review_on)[0]
    if skill == "fixed-deposits":
        return adapter._fds(fs)
    if skill == "education":
        return {**adapter._education(fs, "ug"), **adapter._education(fs, "pg")}
    if skill == "ssy":
        return adapter._ssy(fs, review_on)
    if skill == "retirement":
        return adapter._retirement(fs, review_on)
    if skill == "pf-ppf-nps":
        return adapter._schemes(fs, review_on)[0]
    return {}  # loans and other-goals take their rows from the adapter's values


def _strip(row: dict) -> dict:
    return {k: v for k, v in row.items() if k not in _COMMENT_FIELDS and v not in (None, "")}


def requested_keys(section: Section, values: dict) -> list[str]:
    """The keys this section should write for this deck: tokens present, and
    'list[i].field' for every row that has that field."""
    keys = [t for t in section.tokens if values.get(t)]
    for list_key, field in section.row_fields:
        for i, row in enumerate(values.get(list_key) or []):
            if not isinstance(row, dict):
                continue
            if list_key == "goals" and adapter._is_wedding(row.get("name")) != (section.skill == "marriage"):
                continue
            if row.get(field):
                keys.append(f"{list_key}[{i}].{field}")
    return keys


def template_text(values: dict, key: str) -> str:
    """The adapter's sentence for a scalar token or a 'list[i].field' key."""
    if "[" in key:
        list_key, rest = key.split("[", 1)
        index, field = rest.split("].", 1)
        return str(values[list_key][int(index)].get(field) or "")
    return str(values.get(key) or "")


def build_facts(section: Section, final_state: dict, values: dict, review_on) -> dict | None:
    """{figures, rows, template} for one section, or None when it has nothing to write."""
    keys = requested_keys(section, values)
    if not keys:
        return None
    figures, rows = {}, {}
    for k, v in (_section_output(section.skill, final_state, review_on) or {}).items():
        if k in _COMMENT_FIELDS or v in (None, ""):
            continue
        if isinstance(v, str):
            figures[k] = v
        elif k == "assets" and isinstance(v, dict):
            # Raw float amounts would invite the model to format its own
            # figures; give it the adapter's formatting instead.
            figures["holdings"] = {cls: adapter._money(e.get("amount")) for cls, e in v.items()}
        elif isinstance(v, list) and all(isinstance(r, dict) for r in v):
            rows[k] = [_strip(r) for r in v]
    for list_key, _ in section.row_fields:
        rows[list_key] = [_strip(r) for r in values.get(list_key) or [] if isinstance(r, dict)]
    for k in list(rows):
        rows[k] = {"count": len(rows[k]), "items": rows[k]}
    return {"figures": figures, "rows": rows, "template": {k: template_text(values, k) for k in keys}}


def facts_for_key(facts: dict, key: str) -> dict:
    """What one key's sentence may cite. A row's sentence sees only its own row
    (so one loan's comment cannot quote another loan's rate) plus the section's
    scalar figures; a scalar sees the whole section."""
    if "[" not in key:
        return facts
    list_key, rest = key.split("[", 1)
    index = int(rest.split("]", 1)[0])
    items = (facts["rows"].get(list_key) or {}).get("items") or []
    row = items[index] if index < len(items) else {}
    return {"figures": facts["figures"], "row": row, "template": {key: facts["template"].get(key, "")}}
