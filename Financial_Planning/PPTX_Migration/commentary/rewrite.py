"""Replace template commentary with guarded LLM sentences, key by key.

rewrite() never raises: any failure leaves that key's template sentence in
place and records why in the report.
"""

from __future__ import annotations

import concurrent.futures
import copy
import logging
import os
import time

from . import agent, guard
from .sections import SECTIONS, build_facts, facts_for_key, requested_keys, template_text

log = logging.getLogger("deck.commentary")


def _set(values: dict, key: str, text: str) -> None:
    if "[" in key:
        list_key, rest = key.split("[", 1)
        index, field = rest.split("].", 1)
        values[list_key][int(index)][field] = text
    else:
        values[key] = text


def rewrite(values: dict, final_state: dict, review_on) -> tuple[dict, dict]:
    """(new_values, report). report = {"mode": "llm", "llm": [...], "fallback": {key: reason}}."""
    new_values = copy.deepcopy(values)
    report = {"mode": "llm", "llm": [], "fallback": {}}

    requests, facts_by_key = {}, {}
    for section in SECTIONS:
        try:
            facts = build_facts(section, final_state, values, review_on)
        except Exception as exc:  # a section the adapter could build but we cannot describe
            for key in requested_keys(section, values):
                report["fallback"][key] = f"facts error: {type(exc).__name__}"
            continue
        if facts is None:
            continue
        # Keep payoff conditions and the distinction between projected
        # expenses and income intact, even when the rest of the deck uses AI.
        for key in list(facts["template"]):
            # Empty sections are removed at render time. Exclude their copy
            # from both the Azure request and the delivered-comment counts.
            source = {"allocation_comment": "assets", "freed_cashflow_comment": "freed",
                      "sip_comment": "sip"}.get(key)
            if source and source in values and not values[source]:
                facts["template"].pop(key)
                continue
            fixed = key in {
                "retirement_summary_1", "retirement_summary_2", "annuity_comment",
                "retirement_section_intro", "protection_intro", "cover_gap_comment",
                "ssy_comment", "allocation_comment", "investment_allocation_comment",
                "goals_funding_intro",
            }
            if key in {"ladder_comment", "freed_cashflow_comment"}:
                fixed = "optional" in values.get("freed_cashflow_comment", "").lower()
            if key in {"cashflow_comment", "health_summary"}:
                cash = values.get("cashflow_comment", "")
                fixed = "exceed income" in cash or (key == "cashflow_comment" and "," in cash.split(" coming")[0])
            if key in {"ug_comment", "pg_comment", "sip_comment", "marriage_comment"}:
                fixed = "short" in facts["template"][key].lower()
            if section.skill == "loans" and final_state.get("loan_closure_at_retirement"):
                fixed = True
            if key.startswith("goals["):
                index = int(key.split("[")[1].split("]")[0])
                fixed = key.endswith(".intro") or str(values["goals"][index].get("name") or "").lower().startswith("loan closure")
            if fixed:
                facts["template"].pop(key)
                report["fallback"][key] = "calculated plan statement"
        keys = list(facts["template"])
        if not keys:
            continue
        # An explicit budget per key, under the guard's limit: told only "about
        # the template's length", the model overran it on ~1 in 4 keys.
        budget = {k: max(int(1.1 * len(facts["template"][k])), 70) for k in keys}
        requests[section.skill] = {"keys": keys, "max_chars": budget, "facts": facts}
        for key in keys:
            facts_by_key[key] = facts_for_key(facts, key)

    if not requests:
        return new_values, report

    def fall_back_all(reason: str):
        for key in facts_by_key:
            report["fallback"].setdefault(key, reason)
        log.info("deck commentary: all %d keys fell back (%s)", len(facts_by_key), reason)
        return new_values, report  # still an untouched copy of values

    # One deadline for the whole rewrite, shared by the call and its retry.
    deadline = time.monotonic() + float(os.getenv("DECK_COMMENTARY_TIMEOUT", "90"))
    pool = concurrent.futures.ThreadPoolExecutor(max_workers=1)
    try:
        written = pool.submit(agent.write_deck, requests).result(timeout=max(0.0, deadline - time.monotonic()))
    except concurrent.futures.TimeoutError:
        pool.shutdown(wait=False, cancel_futures=True)
        return fall_back_all("timeout")
    except Exception as exc:
        pool.shutdown(wait=False, cancel_futures=True)
        log.warning("deck commentary agent failed: %s: %s", type(exc).__name__, str(exc)[:200])
        return fall_back_all(f"agent error: {type(exc).__name__}: {str(exc)[:120]}".rstrip(": "))

    # The model occasionally returns only some of the items (seen live: 2 of
    # 21). Ask once more for just the sections with keys missing, within the
    # same deadline. Anything still missing keeps its template sentence.
    retry = {skill: req for skill, req in requests.items() if any(k not in written for k in req["keys"])}
    if retry:
        report["retried"] = sorted(retry)
        try:
            more = pool.submit(agent.write_deck, retry).result(timeout=max(0.0, deadline - time.monotonic()))
            written = {**more, **written}  # first answers win; the retry only fills gaps
        except Exception as exc:  # timeout or error: keep what the first call gave
            log.info("deck commentary retry failed: %s", type(exc).__name__)
    pool.shutdown(wait=False, cancel_futures=True)

    for key, facts in facts_by_key.items():
        text = written.get(key)
        if text is None:
            reason = "missing from response"
        else:
            reason = guard.check(text, facts, template_text(values, key))
        if reason:
            report["fallback"][key] = reason
            log.info("deck commentary: %s kept template (%s)", key, reason)
        else:
            _set(new_values, key, text.strip())
            report["llm"].append(key)
    for key in written:
        if key not in facts_by_key:
            report["fallback"].setdefault(key, "unrequested")
    return new_values, report
