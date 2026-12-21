"""
Shared education target-year logic (UG fixed start at 18, PG immediately after UG).
Used by calculate_education_funding and mirrored in lib/educationTargetYear.ts.
"""

from __future__ import annotations

from datetime import date
from typing import Any

UG_START_AGE = 18
DEFAULT_UG_DURATION = 4
MAX_COURSE_YEARS = 12  # One course, mirrored in lib/educationTargetYear.ts.

# Normalized course key -> years (UG + PG). Edit durations here only.
COURSE_DURATION: dict[str, int] = {
    "BTECH": 4,
    "MBBS": 5,
    "BCOM": 3,
    "BBA": 3,
    "MTECH": 2,
    "MBA": 2,
    "MD": 3,
}


def normalize_course(value: Any) -> str:
    """Case-insensitive; strips non-alphanumeric ('B.Tech' -> 'BTECH')."""
    return "".join(ch for ch in str(value or "").upper() if ch.isalnum())


def parse_duration(value: Any, default: int = DEFAULT_UG_DURATION) -> int:
    if value is None:
        return default
    if isinstance(value, bool):
        return default
    if isinstance(value, (int, float)):
        return int(value)
    digits = "".join(ch for ch in str(value) if ch.isdigit())
    return int(digits) if digits else default


def _is_empty_duration(value: Any) -> bool:
    if value is None:
        return True
    if isinstance(value, str) and not value.strip():
        return True
    return False


def _positive_airtable_duration(value: Any) -> int | None:
    """Non-null positive integer from Airtable; None when missing/zero/invalid."""
    if _is_empty_duration(value):
        return None
    parsed = parse_duration(value, 0)
    return parsed if 0 < parsed <= MAX_COURSE_YEARS else None


def resolve_duration(
    course_value: Any,
    airtable_other_duration: Any,
    default: int = DEFAULT_UG_DURATION,
) -> int:
    """Airtable duration (within bounds) overrides map; else stream map; 'Other' -> field or default."""
    key = normalize_course(course_value)
    if key == "NA":
        return 0
    override = _positive_airtable_duration(airtable_other_duration)
    if override is not None:
        return override
    if key in COURSE_DURATION:
        return COURSE_DURATION[key]
    if key == "OTHER":
        print(f"[edu] WARN Other course missing duration, using default {default}")
        return default
    print(f"[edu] WARN unknown course '{course_value}', using default {default}")
    return default


def ug_start_year_from_dob(dob: date, start_age: int = UG_START_AGE) -> int:
    """Year the child turns `start_age` (existing backend basis: dob.year + 18)."""
    return dob.year + start_age


def _ug_other_duration(child: dict[str, Any]) -> Any:
    return child.get("course_duration_ug", child.get("course_duration"))


def _pg_other_duration(child: dict[str, Any]) -> Any:
    return child.get("course_duration_pg", child.get("post_graduation_course_duration"))


def compute_education_target_years(
    child: dict[str, Any],
    dob: date,
    *,
    reference_date: date | None = None,
) -> dict[str, Any]:
    """Compute UG/PG target years for one child education_plan record."""
    _ = reference_date  # reserved; ug start uses dob.year + 18 only

    ug_start_year = ug_start_year_from_dob(dob)
    ug_stream = child.get("graduation_stream")
    ug_duration = resolve_duration(ug_stream, _ug_other_duration(child), DEFAULT_UG_DURATION)
    # ug_target_year drives workflow inflation (years_to_goal) and the funding deadline.
    # It is the UG START year: fees fall due when the course begins, so the corpus
    # must be ready then (not when the course ends).
    ug_end_year = ug_start_year + ug_duration
    ug_target_year = ug_start_year

    pg_stream_raw = child.get("post_graduation_stream")
    pg_duration = resolve_duration(pg_stream_raw, _pg_other_duration(child), DEFAULT_UG_DURATION)

    pg_target_year: int | None = None
    pg_program_end_year: int | None = None
    pg_start_year: int | None = None
    pg_end_year: int | None = None
    if pg_duration > 0 and normalize_course(pg_stream_raw) != "NA":
        dest = str(child.get("post_graduation_destination") or "").strip().upper()
        if dest not in ("", "NA", "NONE"):
            # pg_target_year = funding year = PG start (= UG end); not PG program completion.
            pg_target_year = ug_end_year
            pg_start_year = pg_target_year
            pg_end_year = ug_end_year + pg_duration
            pg_program_end_year = pg_end_year

    return {
        "ug_duration": ug_duration,
        "ug_start_year": ug_start_year,
        "ug_end_year": ug_end_year,
        "ug_target_year": ug_target_year,
        "pg_stream": pg_stream_raw,
        "pg_duration": pg_duration if pg_target_year is not None else 0,
        "pg_start_year": pg_start_year,
        "pg_end_year": pg_end_year,
        "pg_target_year": pg_target_year,
        "pg_program_end_year": pg_program_end_year,
    }


# Backward-compatible aliases used by older tests/imports
normalize_pg_stream_key = normalize_course


def pg_duration_from_stream(
    stream: Any,
    *,
    ug_style_duration: int,
    default_other: int = DEFAULT_UG_DURATION,
) -> int:
    return resolve_duration(stream, ug_style_duration, default_other)
