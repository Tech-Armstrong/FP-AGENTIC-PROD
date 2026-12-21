"""Accept an LLM sentence only if every figure in it is one the facts state.

check() returns None when the sentence passes, otherwise a short reason.
"""

from __future__ import annotations

import json
import re

# Rupee amounts: ₹1.47 Cr, ₹3.8 L, ₹2,20,000, ₹-4,805, ₹1.2 Crore, ₹24L
_MONEY = re.compile(r"₹\s?-?\d[\d,]*(?:\.\d+)?(?:\s?(?:crores?|cr|lakhs?|lacs?|l)\b)?", re.I)
_PERCENT = re.compile(r"-?\d+(?:\.\d+)?\s?%")
_NUMBER = re.compile(r"\d[\d,]*(?:\.\d+)?")

_UNITS = {"crore": "cr", "crores": "cr", "cr": "cr", "lakh": "l", "lakhs": "l", "lac": "l", "lacs": "l", "l": "l"}

# Counts are written as words in the templates ("Three deposits held"); the
# model may write the digit instead, so a word in the facts allows its digit.
_NUMBER_WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8,
                 "nine": 9, "ten": 10, "eleven": 11, "twelve": 12, "fifteen": 15}

# Promise and product-push language a client deck must never carry. A phrase
# is allowed only when the template sentence for the same key already uses it
# ("a decision to sell", "must buy an annuity").
BANNED = ("tax-free", "tax free", "tax exempt", "no market risk", "without market risk", "guarantee", "assured", "risk-free", "risk free", "will definitely", "sure to",
          "ensur", "best fund", "buy ", "sell ")  # "ensur": ensure, ensures, ensuring, ensured

_FORBIDDEN_MARKUP = ("\n", "\r", "[[", "{{", "*", "#", "`")


def _norm_money(token: str) -> str:
    t = token.lower().replace(" ", "").replace(",", "")
    m = re.match(r"(₹-?[\d.]+)([a-z]*)$", t)
    if not m:
        return t
    return m.group(1) + _UNITS.get(m.group(2), m.group(2))


def _norm_number(token: str) -> str:
    t = token.replace(",", "").replace(" ", "")
    if "." in t:
        t = t.rstrip("0").rstrip(".")
    return t


def extract(text: str) -> tuple[set[str], set[str], set[str]]:
    """(money, percents, bare numbers) mentioned in text, normalised."""
    money = {_norm_money(m) for m in _MONEY.findall(text)}
    rest = _MONEY.sub(" ", text)
    percents = {_norm_number(p.replace("%", "")) + "%" for p in _PERCENT.findall(rest)}
    rest = _PERCENT.sub(" ", rest)
    numbers = {_norm_number(n) for n in _NUMBER.findall(rest)}
    return money, percents, numbers


def allowed_from(facts) -> tuple[set[str], set[str], set[str]]:
    """Everything a sentence may cite: each figure in the facts, plus the bare
    number inside each amount or percentage, plus the digit for a number word."""
    blob = facts if isinstance(facts, str) else json.dumps(facts, ensure_ascii=False)
    money, percents, numbers = extract(blob)
    numbers |= {_norm_number(n) for tok in money | percents for n in _NUMBER.findall(tok)}
    lowered = blob.lower()
    numbers |= {str(v) for w, v in _NUMBER_WORDS.items() if re.search(rf"\b{w}\b", lowered)}
    return money, percents, numbers


def check(text: str, facts, template_text: str) -> str | None:
    """None if `text` may replace `template_text`; else why not."""
    if not isinstance(text, str) or not text.strip():
        return "empty"
    text = text.strip()
    for mark in _FORBIDDEN_MARKUP:
        if mark in text:
            return f"markup: {mark!r}"
    limit = max(int(1.3 * len(template_text or "")), 80)
    if len(text) > limit:
        return f"too long: {len(text)} > {limit}"
    lowered, template_lowered = text.lower(), (template_text or "").lower()
    for phrase in BANNED:
        if phrase in lowered and phrase not in template_lowered:
            return f"banned phrase: {phrase.strip()!r}"
    money, percents, numbers = extract(text)
    ok_money, ok_percents, ok_numbers = allowed_from(facts)
    for value, pool in ((money, ok_money), (percents, ok_percents), (numbers, ok_numbers)):
        missing = sorted(value - pool)
        if missing:
            return f"ungrounded: {', '.join(missing)}"
    return None
