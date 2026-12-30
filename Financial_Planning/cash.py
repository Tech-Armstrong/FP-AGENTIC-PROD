"""Bank cash is one asset. Its earmarks are never additional holdings."""
from math import isfinite


def bank_cash(summary):
    """Resolve the balance and allocation limit for the dashboard and planner."""
    warnings = []
    errors = []

    def amount(key):
        value = summary.get(key)
        if value in (None, "", "NA"):
            return None
        try:
            number = float(str(value).replace(",", "").strip())
            if isfinite(number) and number >= 0:
                return round(number, 2)
        except (ValueError, TypeError):
            pass
        errors.append(f"Enter a non-negative amount for {key}.")
        return None

    balance = amount("cash_at_bank")
    requested = amount("lump_sum_available") or 0.0
    reserve = amount("emergency_fund_maintained") or 0.0
    if balance is None:
        # Legacy records only declare an investable amount. A reserve could
        # already be included in another instrument, so never add it to assets.
        warnings.append("Bank balance missing. Net worth includes only declared investable cash.")
        if requested and reserve:
            warnings.append("Confirm that the investment amount excludes the emergency reserve.")
        total = requested
    else:
        total = balance
        if reserve > total:
            errors.append("Emergency reserve exceeds cash at bank.")
        elif requested > total:
            errors.append("Investment amount exceeds cash at bank.")
        elif round(requested + reserve, 2) > total:
            errors.append("Investment amount overlaps the emergency reserve. Reduce it before planning.")
        elif round(total - requested - reserve, 2) > 0:
            warnings.append("Some bank cash has no assigned purpose. It is excluded from goal funding.")

    return {"total": total, "investable": requested if not errors else 0.0,
            "warnings": warnings, "errors": errors}
