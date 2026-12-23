"""Education destination and stream field whitelist and coercion for Airtable PATCH."""

from __future__ import annotations

EDUCATION_DESTINATION_FIELDS = frozenset(
    {
        f"child_{slot}_{suffix}"
        for slot in (1, 2, 3)
        for suffix in ("graduation_destination", "post_graduation_destination")
    }
)

ALLOWED_DESTINATIONS = frozenset({"Domestic", "International"})

EDUCATION_STREAM_FIELDS = frozenset(
    {
        f"child_{slot}_{suffix}"
        for slot in (1, 2, 3)
        for suffix in ("graduation_stream", "post_graduation_stream")
    }
)

# Values already used in Airtable; each maps to a course duration in education_target_years.py.
UG_STREAMS = ("B.Tech", "MBBS", "B.Com", "BBA", "Other")
PG_STREAMS = ("M.Tech", "MBA", "MD", "Other")

EDUCATION_PATCH_FIELDS = EDUCATION_DESTINATION_FIELDS | EDUCATION_STREAM_FIELDS


class EducationPatchValidationError(ValueError):
    """Raised when education PATCH fields are invalid."""


def coerce_education_destination(value) -> str:
    if value is None or value == "":
        raise EducationPatchValidationError("Destination is required")

    normalized = str(value).strip().lower()
    if normalized == "domestic":
        return "Domestic"
    if normalized == "international":
        return "International"
    raise EducationPatchValidationError(
        f"Invalid education destination: {value!r}. Use Domestic or International."
    )


def _course_key(value) -> str:
    return "".join(ch for ch in str(value or "").upper() if ch.isalnum())


def coerce_education_stream(key: str, value) -> str:
    """Case/punctuation-insensitive match against the allowed streams ('btech' -> 'B.Tech')."""
    if value is None or str(value).strip() == "":
        raise EducationPatchValidationError("Stream is required")
    options = PG_STREAMS if key.endswith("post_graduation_stream") else UG_STREAMS
    wanted = _course_key(value)
    for option in options:
        if _course_key(option) == wanted:
            return option
    raise EducationPatchValidationError(
        f"Invalid education stream: {value!r}. Use one of: {', '.join(options)}."
    )


def coerce_education_value(key: str, value) -> str:
    if key in EDUCATION_DESTINATION_FIELDS:
        return coerce_education_destination(value)
    if key in EDUCATION_STREAM_FIELDS:
        return coerce_education_stream(key, value)
    raise EducationPatchValidationError(f"Unknown education field: {key}")


def validate_education_patch_fields(fields: dict) -> dict[str, str]:
    if not fields:
        raise EducationPatchValidationError("At least one education field is required")

    unknown = set(fields) - EDUCATION_PATCH_FIELDS
    if unknown:
        raise EducationPatchValidationError(
            f"Unknown education fields: {', '.join(sorted(unknown))}"
        )

    return {key: coerce_education_value(key, value) for key, value in fields.items()}
