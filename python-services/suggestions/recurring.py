"""Detect conservative monthly calendar patterns for merchant histories.

Python provides pattern evidence only. It does not create Bills or mutate any
WalletWise financial state.

A billing day of 31 means day 31 when available, otherwise the last day of a
shorter month. A billing day of 28 stays on the 28th, including after February.

The detector deliberately requires an exact calendar-day fit. Payments that
move for weekends or public holidays remain unclassified until a separate
posting-date tolerance policy is added.
"""

import calendar
from datetime import date
from statistics import pstdev

from date_utils import parse_date


MINIMUM_OBSERVATIONS = 3
MINIMUM_PATTERN_RATIO = 0.75


# ======================================================
# INTERVALS
# ======================================================

def calculate_intervals(dates):
    """Return day gaps between adjacent dates supplied in sorted order."""

    return [
        (dates[index] - dates[index - 1]).days
        for index in range(1, len(dates))
    ]


# ======================================================
# BASIC STATISTICS
# ======================================================

def _average(values):
    if not values:
        return None

    return sum(values) / len(values)


def _std_dev(values):
    if not values:
        return None

    if len(values) == 1:
        return 0.0

    return pstdev(values)


# ======================================================
# ADD ONE MONTH
# ======================================================

def add_one_month(date_value, billing_day=None):
    """Move one calendar month forward and clamp the intended billing day."""

    parsed_date = parse_date(date_value)

    if parsed_date is None:
        raise ValueError("date_value must be a valid date")

    if billing_day is None:
        billing_day = parsed_date.day

    if (
        not isinstance(billing_day, int)
        or isinstance(billing_day, bool)
        or not 1 <= billing_day <= 31
    ):
        raise ValueError(
            "billing_day must be an integer from 1 to 31"
        )

    if parsed_date.month == 12:
        next_year = parsed_date.year + 1
        next_month = 1
    else:
        next_year = parsed_date.year
        next_month = parsed_date.month + 1

    if next_year > date.max.year:
        raise OverflowError(
            "The next month exceeds the supported date range"
        )

    days_in_next_month = calendar.monthrange(
        next_year,
        next_month,
    )[1]

    safe_day = min(
        billing_day,
        days_in_next_month,
    )

    return date(
        next_year,
        next_month,
        safe_day,
    )


# ======================================================
# BILLING DAY MATCH
# ======================================================

def _matches_billing_day(
    observed_date,
    billing_day,
):
    """Return whether a date matches a candidate billing day."""

    days_in_month = calendar.monthrange(
        observed_date.year,
        observed_date.month,
    )[1]

    return (
        observed_date.day
        == min(
            billing_day,
            days_in_month,
        )
    )


# ======================================================
# MONTH NUMBER
#
# Converts:
#
# Jan 2026
# Feb 2026
# ...
#
# into sequential month numbers.
#
# This makes December → January comparisons easy.
# ======================================================

def _month_number(observed_date):
    return (
        observed_date.year * 12
        + observed_date.month
    )


# ======================================================
# MONTHLY PATTERN DETECTOR
#
# Old contract preserved:
#
# isMonthly
# averageIntervalDays
# predictedNextDate
#
# New evidence added:
#
# billingDay
# observedDateCount
# matchingDateCount
# patternCoverage
# monthlyGapRatio
# intervalStdDevDays
# matchingAverageIntervalDays
# matchingIntervalStdDevDays
# ======================================================

def detect_monthly_pattern(transactions):
    """Detect one conservative monthly billing pattern."""

    # Duplicate payments on exactly the same date should
    # not count as additional timing evidence.
    observed_dates = set()

    for transaction in transactions:
        if not isinstance(
            transaction,
            dict,
        ):
            continue

        parsed_date = parse_date(
            transaction.get("date")
        )

        if parsed_date is not None:
            observed_dates.add(
                parsed_date
            )

    dates = sorted(
        observed_dates
    )

    all_intervals = calculate_intervals(
        dates
    )

    result = {
        "isMonthly": False,

        "averageIntervalDays": (
            round(
                _average(
                    all_intervals
                ),
                2,
            )
            if all_intervals
            else None
        ),

        "intervalStdDevDays": (
            round(
                _std_dev(
                    all_intervals
                ),
                2,
            )
            if all_intervals
            else None
        ),

        "predictedNextDate": None,

        "billingDay": None,

        "observedDateCount": len(
            dates
        ),

        "matchingDateCount": 0,

        "patternCoverage": 0.0,

        "monthlyGapRatio": 0.0,

        "matchingAverageIntervalDays": None,

        "matchingIntervalStdDevDays": None,
    }

    # ==================================================
    # NOT ENOUGH HISTORY
    # ==================================================

    if (
        len(dates)
        < MINIMUM_OBSERVATIONS
    ):
        return result

    best_billing_day = None
    best_matching_dates = None

    best_date_coverage = 0.0
    best_monthly_gap_ratio = 0.0

    best_evidence = None

    # ==================================================
    # TRY ALL POSSIBLE BILLING DAYS
    # ==================================================

    for billing_day in range(
        1,
        32,
    ):
        matching_dates = [
            observed_date
            for observed_date in dates
            if _matches_billing_day(
                observed_date,
                billing_day,
            )
        ]

        if (
            len(matching_dates)
            < MINIMUM_OBSERVATIONS
        ):
            continue

        # ==============================================
        # COVERAGE
        #
        # Example:
        #
        # 4 matching dates
        # 5 total dates
        #
        # = 80%
        # ==============================================

        date_coverage = (
            len(matching_dates)
            / len(dates)
        )

        if (
            date_coverage
            < MINIMUM_PATTERN_RATIO
        ):
            continue

        # ==============================================
        # CONSECUTIVE MONTHS
        # ==============================================

        consecutive_month_gaps = sum(
            _month_number(
                current_date
            )
            - _month_number(
                previous_date
            )
            == 1
            for (
                previous_date,
                current_date,
            ) in zip(
                matching_dates,
                matching_dates[1:],
            )
        )

        # At least two genuine month-to-month transitions.
        if (
            consecutive_month_gaps
            < MINIMUM_OBSERVATIONS - 1
        ):
            continue

        monthly_gap_ratio = (
            consecutive_month_gaps
            / (
                len(
                    matching_dates
                )
                - 1
            )
        )

        if (
            monthly_gap_ratio
            < MINIMUM_PATTERN_RATIO
        ):
            continue

        # ==============================================
        # BEST PATTERN
        #
        # Prefer:
        #
        # 1. more matching observations
        # 2. more consecutive monthly gaps
        # 3. greater coverage
        # 4. greater monthly consistency
        # 5. smaller day if otherwise identical
        # ==============================================

        evidence = (
            len(
                matching_dates
            ),
            consecutive_month_gaps,
            date_coverage,
            monthly_gap_ratio,
            -billing_day,
        )

        if (
            best_evidence is None
            or evidence > best_evidence
        ):
            best_evidence = evidence

            best_billing_day = (
                billing_day
            )

            best_matching_dates = (
                matching_dates
            )

            best_date_coverage = (
                date_coverage
            )

            best_monthly_gap_ratio = (
                monthly_gap_ratio
            )

    # ==================================================
    # NO MONTHLY PATTERN
    # ==================================================

    if (
        best_matching_dates
        is None
    ):
        return result

    # ==================================================
    # PATTERN STATISTICS
    # ==================================================

    matching_intervals = (
        calculate_intervals(
            best_matching_dates
        )
    )

    result["isMonthly"] = True

    result["billingDay"] = (
        best_billing_day
    )

    result["matchingDateCount"] = len(
        best_matching_dates
    )

    result["patternCoverage"] = round(
        best_date_coverage,
        4,
    )

    result["monthlyGapRatio"] = round(
        best_monthly_gap_ratio,
        4,
    )

    result[
        "matchingAverageIntervalDays"
    ] = (
        round(
            _average(
                matching_intervals
            ),
            2,
        )
        if matching_intervals
        else None
    )

    result[
        "matchingIntervalStdDevDays"
    ] = (
        round(
            _std_dev(
                matching_intervals
            ),
            2,
        )
        if matching_intervals
        else None
    )

    # ==================================================
    # NEXT EXPECTED DATE
    # ==================================================

    try:
        predicted_date = (
            add_one_month(
                best_matching_dates[-1],
                billing_day=best_billing_day,
            )
        )

    except OverflowError:
        return result

    # IMPORTANT:
    #
    # Do NOT automatically roll an overdue prediction
    # forward.
    #
    # Example:
    #
    # expected 28 Oct
    # today 31 Oct
    #
    # predictedNextDate stays:
    #
    # 28 Oct
    #
    # Node can then understand:
    #
    # daysUntilDue = -3
    #
    # as overdue evidence.
    result[
        "predictedNextDate"
    ] = predicted_date.isoformat()

    return result