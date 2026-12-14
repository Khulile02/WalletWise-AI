"""One date parser shared by the API, suggestion engine, and recurrence code."""

import re
from datetime import date, datetime


ISO_DATE_PATTERN = re.compile(
    r"[0-9]{4}-[0-9]{2}-[0-9]{2}"
)


def parse_date(value):
    """Return a date, or None when the value is not a supported valid date."""

    # datetime inherits from date, so check datetime first.
    if isinstance(value, datetime):
        return value.date()

    if isinstance(value, date):
        return value

    # Do not silently convert arbitrary objects or numbers.
    if not isinstance(value, str):
        return None

    # Require exact YYYY-MM-DD format.
    if ISO_DATE_PATTERN.fullmatch(value) is None:
        return None

    try:
        return date.fromisoformat(value)

    except ValueError:
        return None