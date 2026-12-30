"""Read one-time goals from Airtable without requiring a selector column."""
from datetime import date
from decimal import Decimal, InvalidOperation
import re


def _number(value):
    if isinstance(value, bool):
        return None
    try:
        number = Decimal(str(value).strip().replace(",", ""))
        if number.is_finite() and 0 < number <= 10**15:
            return number
    except InvalidOperation:
        pass
    return None


def read_financial_goals(fields, current_year=None):
    year = current_year or date.today().year
    goals, warnings, seen = [], [], set()
    raw = fields.get("other_financial_goals") or []
    labels = raw if isinstance(raw, list) else str(raw).split(",")
    selected = {str(v).strip().casefold().replace("vaccation", "vacation") for v in labels}
    selected.discard("")

    unmatched = selected.copy()

    def add(label, amount_key, year_key, name=None, child_slot=None):
        amount_raw, year_raw = fields.get(amount_key), fields.get(year_key)
        amount, target = _number(amount_raw), _number(year_raw)
        custom = label == "Other Goal"
        title = name or label
        if (child_slot or not name) and not any(v not in (None, "", 0, "0") for v in (amount_raw, year_raw)):
            return
        unmatched.discard(label.casefold())
        unmatched.discard(title.casefold())
        if not amount or not target or target != int(target) or not year <= target <= 9999:
            warnings.append(f"{title} was skipped. Enter a positive amount and a whole target year of {year} or later.")
            return
        if custom and not name:
            warnings.append("A custom goal has no name. It appears as Other Goal.")
        if selected and not child_slot and label.casefold() not in selected and title.casefold() not in selected:
            warnings.append(f"{title} has an amount and year but was not selected. Review its inclusion.")
        key = " ".join(title.casefold().split()), target, amount
        if key[0] == "retirement":
            warnings.append("A custom goal named Retirement was skipped. Give it a distinct name.")
            return
        if key in seen:
            warnings.append(f"Duplicate {title} for {target} was counted once.")
            return
        seen.add(key)
        goal = {"goal_name": title, "capital_required_today": float(amount), "target_year": int(target)}
        if child_slot:
            goal["child_slot"] = child_slot
        goals.append(goal)

    add("Home Purchase - Residential", "capital_required_for_home_purchase", "target_year_home_purchase")
    add("Real Estate", "capital_required_real_estate", "target_year_real_estate")
    add("Car", "capital_required_car", "target_year_car")
    # The original base spells this field "vaccation". Never pair values across slots.
    for suffix in ("vacation", "vaccation"):
        add("Vacation", f"capital_required_{suffix}", f"target_year_{suffix}")

    # Existing unsuffixed custom goal plus optional numbered triples, including sparse rows.
    slots = {int(m[1]) for field in fields if (m := re.fullmatch(
        r"(?:other_goal_name|capital_required_other_goal|target_year_other_goal)_([1-9][0-9]*)", field))}
    for suffix in [""] + [f"_{slot}" for slot in sorted(slots)]:
        name = str(fields.get("other_goal_name" + suffix) or "").strip()
        add("Other Goal", "capital_required_other_goal" + suffix, "target_year_other_goal" + suffix, name)
    # Marriage goals belong to a child, so they need no selection. "<name> Marriage" is the form
    # the allocation step recognises when it draws on that child's SSY account.
    marriage_slots = {int(m[1]) for field in fields if (m := re.fullmatch(
        r"child_([1-9][0-9]*)_marriage_target_(?:amount|year)", field))}
    for slot in sorted(marriage_slots):
        child = " ".join(str(fields.get(f"child_{slot}_name") or "").split())
        add("Marriage", f"child_{slot}_marriage_target_amount", f"child_{slot}_marriage_target_year",
            f"{child or f'Child {slot}'} Marriage", child_slot=slot)
    for label in sorted(unmatched):
        warnings.append(f"Review the selection '{label}'. No matching goal fields were found.")
    return goals, list(dict.fromkeys(warnings))
