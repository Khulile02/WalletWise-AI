"""WalletWise recurring-payment suggestion engine.

Python is a pattern/evidence service.

It does NOT decide whether a financial change is safe and it never mutates:

- Bills
- Budgets
- Goals
- Debts
- Transactions

Node remains the financial authority.

This module returns only well-supported MONTHLY recurring-payment candidates.

Generic repeated merchants are intentionally excluded because Node may turn a
Python candidate into a CREATE_BILL Suggestion.
"""

from datetime import date
from math import isfinite
from statistics import pstdev

from date_utils import parse_date

from recurring import (
    detect_monthly_pattern,
)

from merchant_normalizer import (
    normalize_merchant,
    merchant_display_name,
)


# ======================================================
# CONSTANTS
# ======================================================

MINIMUM_SUGGESTION_SCORE = 15

AMOUNT_CONSISTENCY_TOLERANCE = 0.10


# ======================================================
# AVERAGE
# ======================================================

def calculate_average(numbers):
    """Return a finite arithmetic mean."""

    if not numbers:
        return 0.0

    # Divide before summing to reduce risk of overflow.
    average = sum(
        number / len(numbers)
        for number in numbers
    )

    if not isfinite(
        average
    ):
        raise ValueError(
            "amounts are too large to average safely"
        )

    return average


# ======================================================
# GROUP TRANSACTIONS BY MERCHANT
# ======================================================

def group_transactions_by_merchant(
    transactions,
):
    """Group transactions using canonical merchant normalization."""

    groups = {}

    for transaction in transactions:
        merchant_key = (
            normalize_merchant(
                transaction.get(
                    "merchant"
                )
            )
        )

        if not merchant_key:
            continue

        groups.setdefault(
            merchant_key,
            [],
        ).append(
            transaction
        )

    return groups


# ======================================================
# TRANSACTION AMOUNTS
# ======================================================

def get_transaction_amounts(
    transactions,
):
    """Return finite absolute transaction amounts."""

    amounts = []

    for transaction in transactions:
        amount = transaction.get(
            "amount"
        )

        if (
            isinstance(
                amount,
                bool,
            )
            or not isinstance(
                amount,
                (
                    int,
                    float,
                ),
            )
        ):
            continue

        try:
            numeric_amount = float(
                amount
            )

        except (
            OverflowError,
            ValueError,
        ):
            continue

        if isfinite(
            numeric_amount
        ):
            amounts.append(
                abs(
                    numeric_amount
                )
            )

    return amounts


# ======================================================
# AMOUNT EVIDENCE
#
# Example:
#
# Netflix:
#
# 219
# 219
# 219
#
# isAmountConsistent = true
#
# Electricity:
#
# 850
# 1050
# 930
#
# may become VARIABLE.
# ======================================================

def get_amount_evidence(
    transactions,
):
    amounts = (
        get_transaction_amounts(
            transactions
        )
    )

    if not amounts:
        return {
            "averageAmount": 0.0,

            "minimumAmount": 0.0,

            "maximumAmount": 0.0,

            "amountStdDev": 0.0,

            "amountVariancePercentage": 0.0,

            "amountMaxDeviationPercentage": 0.0,

            "isAmountConsistent": False,
        }

    average_amount = (
        calculate_average(
            amounts
        )
    )

    minimum_amount = min(
        amounts
    )

    maximum_amount = max(
        amounts
    )

    amount_std_dev = (
        pstdev(
            amounts
        )
        if len(amounts) > 1
        else 0.0
    )

    if (
        average_amount >
        0
    ):
        amount_variance_percentage = (
            amount_std_dev
            / average_amount
        ) * 100

        amount_max_deviation_percentage = (
            max(
                abs(
                    amount
                    - average_amount
                )
                / average_amount
                for amount in amounts
            )
            * 100
        )

    else:
        amount_variance_percentage = 0.0

        amount_max_deviation_percentage = 0.0

    is_consistent = (
        average_amount >
        0
        and
        amount_max_deviation_percentage
        <= (
            AMOUNT_CONSISTENCY_TOLERANCE
            * 100
        )
    )

    return {
        "averageAmount":
            round(
                average_amount,
                2,
            ),

        "minimumAmount":
            round(
                minimum_amount,
                2,
            ),

        "maximumAmount":
            round(
                maximum_amount,
                2,
            ),

        "amountStdDev":
            round(
                amount_std_dev,
                2,
            ),

        "amountVariancePercentage":
            round(
                amount_variance_percentage,
                2,
            ),

        "amountMaxDeviationPercentage":
            round(
                amount_max_deviation_percentage,
                2,
            ),

        "isAmountConsistent":
            is_consistent,
    }


# ======================================================
# BACKWARD-COMPATIBLE CONSISTENCY HELPER
# ======================================================

def has_consistent_amounts(
    transactions,
):
    return get_amount_evidence(
        transactions
    )[
        "isAmountConsistent"
    ]


# ======================================================
# LAST SEEN
# ======================================================

def get_last_seen_date(
    transactions,
):
    dates = []

    for transaction in transactions:
        parsed_date = parse_date(
            transaction.get(
                "date"
            )
        )

        if parsed_date:
            dates.append(
                parsed_date
            )

    return (
        max(
            dates
        )
        if dates
        else None
    )


# ======================================================
# RECENCY SCORE
# ======================================================

def calculate_recency_score(
    transactions,
    reference_date,
):
    last_seen = (
        get_last_seen_date(
            transactions
        )
    )

    if (
        last_seen
        is None
    ):
        return 0

    days_since_last_seen = (
        reference_date
        - last_seen
    ).days

    if (
        days_since_last_seen <
        0
    ):
        return 0

    if (
        days_since_last_seen <=
        40
    ):
        return 15

    if (
        days_since_last_seen <=
        90
    ):
        return 10

    if (
        days_since_last_seen <=
        180
    ):
        return 5

    return 0


# ======================================================
# DUE-SOON SCORE
# ======================================================

def calculate_due_soon_score(
    predicted_next_date,
    reference_date,
):
    if not predicted_next_date:
        return 0

    predicted_date = parse_date(
        predicted_next_date
    )

    if not predicted_date:
        return 0

    days_until_due = (
        predicted_date
        - reference_date
    ).days

    # Recently overdue.
    if (
        -7 <=
        days_until_due <
        0
    ):
        return 20

    # Due today.
    if (
        days_until_due ==
        0
    ):
        return 25

    # 1–3 days.
    if (
        1 <=
        days_until_due <=
        3
    ):
        return 20

    # 4–7 days.
    if (
        4 <=
        days_until_due <=
        7
    ):
        return 15

    # 8–14 days.
    if (
        8 <=
        days_until_due <=
        14
    ):
        return 5

    return 0


# ======================================================
# RANKING SCORE
#
# IMPORTANT:
#
# This is ranking priority.
#
# It is NOT the same thing as statistical confidence.
# ======================================================

def calculate_suggestion_score(
    merchant_transactions,
    recurring_result,
    reference_date,
):
    score = 0

    occurrence_count = len(
        merchant_transactions
    )

    # ==================================================
    # HISTORY SIZE
    # ==================================================

    if (
        occurrence_count >=
        6
    ):
        score += 20

    elif (
        occurrence_count >=
        3
    ):
        score += 15

    elif (
        occurrence_count ==
        2
    ):
        score += 5

    # ==================================================
    # REPEATED MERCHANT
    # ==================================================

    if (
        occurrence_count >=
        2
    ):
        score += 10

    # ==================================================
    # AMOUNT CONSISTENCY
    # ==================================================

    if (
        has_consistent_amounts(
            merchant_transactions
        )
    ):
        score += 15

    # ==================================================
    # MONTHLY PATTERN
    # ==================================================

    if (
        recurring_result.get(
            "isMonthly"
        )
        is True
    ):
        score += 40

    # ==================================================
    # RECENCY
    # ==================================================

    score += (
        calculate_recency_score(
            merchant_transactions,
            reference_date,
        )
    )

    # ==================================================
    # DUE SOON
    # ==================================================

    score += (
        calculate_due_soon_score(
            recurring_result.get(
                "predictedNextDate"
            ),
            reference_date,
        )
    )

    return min(
        score,
        100,
    )


# ======================================================
# PATTERN CONFIDENCE
#
# Unlike ranking score, confidence ignores urgency.
#
# Confidence uses:
#
# observations
# pattern coverage
# month-to-month consistency
# amount stability
# ======================================================

def calculate_pattern_confidence(
    merchant_transactions,
    recurring_result,
    amount_evidence,
):
    occurrence_count = len(
        merchant_transactions
    )

    # Up to 20%.
    observation_score = (
        min(
            occurrence_count / 6,
            1.0,
        )
        * 0.20
    )

    # Up to 35%.
    coverage_score = (
        min(
            max(
                float(
                    recurring_result.get(
                        "patternCoverage"
                    )
                    or 0
                ),
                0.0,
            ),
            1.0,
        )
        * 0.35
    )

    # Up to 30%.
    monthly_gap_score = (
        min(
            max(
                float(
                    recurring_result.get(
                        "monthlyGapRatio"
                    )
                    or 0
                ),
                0.0,
            ),
            1.0,
        )
        * 0.30
    )

    # Up to 15%.
    if (
        amount_evidence[
            "isAmountConsistent"
        ]
    ):
        amount_score = 0.15

    else:
        variance = (
            amount_evidence[
                "amountVariancePercentage"
            ]
        )

        if (
            variance <=
            15
        ):
            amount_score = 0.10

        elif (
            variance <=
            25
        ):
            amount_score = 0.05

        else:
            amount_score = 0.0

    confidence = (
        observation_score
        + coverage_score
        + monthly_gap_score
        + amount_score
    )

    return round(
        min(
            max(
                confidence,
                0.0,
            ),
            1.0,
        ),
        4,
    )


# ======================================================
# CONFIDENCE LABEL
# ======================================================

def get_confidence_label(
    confidence,
):
    if (
        confidence >=
        0.90
    ):
        return "STRONG"

    if (
        confidence >=
        0.75
    ):
        return "GOOD"

    if (
        confidence >=
        0.60
    ):
        return "POSSIBLE"

    return "LOW"


# ======================================================
# HUMAN REASON
# ======================================================

def build_suggestion_reason(
    days_until_due,
    amount_type,
):
    amount_text = (
        "with a stable amount"
        if amount_type == "FIXED"
        else "with a variable amount"
    )

    if (
        days_until_due ==
        0
    ):
        return (
            f"Recurring monthly payment "
            f"{amount_text}, expected today."
        )

    if (
        days_until_due
        is not None
        and
        1 <=
        days_until_due <=
        3
    ):
        return (
            f"Recurring monthly payment "
            f"{amount_text}, due soon."
        )

    if (
        days_until_due
        is not None
        and
        -7 <=
        days_until_due <
        0
    ):
        return (
            f"Recurring monthly payment "
            f"{amount_text} that may now be overdue."
        )

    return (
        f"Recurring monthly payment "
        f"{amount_text}."
    )


# ======================================================
# TRANSACTION IDS
#
# Supports several input shapes without inventing IDs.
# ======================================================

def get_transaction_ids(
    transactions,
):
    transaction_ids = []

    for transaction in transactions:
        value = (
            transaction.get(
                "id"
            )
            or transaction.get(
                "transactionId"
            )
            or transaction.get(
                "transaction_id"
            )
        )

        if (
            value is None
        ):
            continue

        text_value = str(
            value
        ).strip()

        if (
            text_value
            and text_value
            not in transaction_ids
        ):
            transaction_ids.append(
                text_value
            )

    return transaction_ids


# ======================================================
# VALIDATE / PREPARE TRANSACTION HISTORY
# ======================================================

def prepare_transaction_history(
    transactions,
    reference_date,
):
    eligible_transactions = []

    for (
        index,
        transaction,
    ) in enumerate(
        transactions
    ):
        if not isinstance(
            transaction,
            dict,
        ):
            raise ValueError(
                f"transactions[{index}] "
                "must be a dictionary"
            )

        merchant = (
            transaction.get(
                "merchant"
            )
        )

        if (
            merchant is not None
            and
            not isinstance(
                merchant,
                str,
            )
        ):
            raise ValueError(
                f"transactions[{index}].merchant "
                "must be text or null"
            )

        parsed_date = parse_date(
            transaction.get(
                "date"
            )
        )

        if (
            parsed_date
            is None
        ):
            raise ValueError(
                f"transactions[{index}].date "
                "must be a valid YYYY-MM-DD date"
            )

        amount = transaction.get(
            "amount"
        )

        if (
            isinstance(
                amount,
                bool,
            )
            or
            not isinstance(
                amount,
                (
                    int,
                    float,
                ),
            )
        ):
            raise ValueError(
                f"transactions[{index}].amount "
                "must be a number"
            )

        try:
            numeric_amount = float(
                amount
            )

        except (
            OverflowError,
            ValueError,
        ) as error:
            raise ValueError(
                f"transactions[{index}].amount "
                "must be finite"
            ) from error

        if not isfinite(
            numeric_amount
        ):
            raise ValueError(
                f"transactions[{index}].amount "
                "must be finite"
            )

        # Ignore future knowledge.
        if (
            parsed_date >
            reference_date
        ):
            continue

        cleaned_transaction = dict(
            transaction
        )

        cleaned_transaction[
            "date"
        ] = parsed_date.isoformat()

        cleaned_transaction[
            "amount"
        ] = numeric_amount

        eligible_transactions.append(
            cleaned_transaction
        )

    return eligible_transactions


# ======================================================
# SORT TRANSACTIONS
# ======================================================

def _transaction_date_sort_key(
    transaction,
):
    parsed_date = parse_date(
        transaction.get(
            "date"
        )
    )

    return (
        parsed_date
        or date.min
    )


# ======================================================
# GENERATE SUGGESTIONS
#
# IMPORTANT:
#
# Only actual MONTHLY patterns are returned.
#
# Merely repeated merchants are excluded.
#
# This protects Node from turning a non-monthly repeated
# purchase into a monthly Bill.
# ======================================================

def generate_suggestions(
    transactions,
    reference_date=None,
):
    # ==================================================
    # VALIDATE INPUT
    # ==================================================

    if (
        transactions
        is None
    ):
        transactions = []

    if not isinstance(
        transactions,
        list,
    ):
        raise ValueError(
            "transactions must be a list"
        )

    # ==================================================
    # REFERENCE DATE
    # ==================================================

    if (
        reference_date
        is None
    ):
        reference_date = (
            date.today()
        )

    else:
        parsed_reference_date = (
            parse_date(
                reference_date
            )
        )

        if (
            not parsed_reference_date
        ):
            raise ValueError(
                "reference_date must use YYYY-MM-DD format"
            )

        reference_date = (
            parsed_reference_date
        )

    # ==================================================
    # CLEAN HISTORY
    # ==================================================

    transactions = (
        prepare_transaction_history(
            transactions,
            reference_date,
        )
    )

    merchant_groups = (
        group_transactions_by_merchant(
            transactions
        )
    )

    suggestions = []

    # ==================================================
    # ANALYSE EACH MERCHANT
    # ==================================================

    for (
        merchant_key,
        merchant_transactions,
    ) in merchant_groups.items():

        # The monthly detector requires at least three
        # observations.
        if (
            len(
                merchant_transactions
            )
            < 3
        ):
            continue

        merchant_transactions = sorted(
            merchant_transactions,
            key=_transaction_date_sort_key,
        )

        # ==============================================
        # RECURRING PATTERN
        # ==============================================

        recurring_result = (
            detect_monthly_pattern(
                merchant_transactions
            )
        )

        # ==============================================
        # IMPORTANT SAFETY FILTER
        #
        # Python is currently feeding CREATE_BILL
        # candidates in Node.
        #
        # A generic repeated merchant must therefore NOT
        # leave Python as a recurring-payment candidate.
        # ==============================================

        if (
            recurring_result.get(
                "isMonthly"
            )
            is not True
        ):
            continue

        # ==============================================
        # RANKING SCORE
        # ==============================================

        score = (
            calculate_suggestion_score(
                merchant_transactions,
                recurring_result,
                reference_date,
            )
        )

        if (
            score <
            MINIMUM_SUGGESTION_SCORE
        ):
            continue

        # ==============================================
        # AMOUNT EVIDENCE
        # ==============================================

        amount_evidence = (
            get_amount_evidence(
                merchant_transactions
            )
        )

        expected_amount = (
            amount_evidence[
                "averageAmount"
            ]
        )

        if (
            expected_amount <=
            0
        ):
            continue

        amount_type = (
            "FIXED"
            if amount_evidence[
                "isAmountConsistent"
            ]
            else "VARIABLE"
        )

        # ==============================================
        # LAST SEEN
        # ==============================================

        last_seen = (
            get_last_seen_date(
                merchant_transactions
            )
        )

        # ==============================================
        # NEXT DATE
        # ==============================================

        predicted_next_date = (
            recurring_result.get(
                "predictedNextDate"
            )
        )

        days_until_due = None

        if predicted_next_date:
            predicted_date = (
                parse_date(
                    predicted_next_date
                )
            )

            if predicted_date:
                days_until_due = (
                    predicted_date
                    - reference_date
                ).days

        # ==============================================
        # PATTERN CONFIDENCE
        # ==============================================

        confidence = (
            calculate_pattern_confidence(
                merchant_transactions,
                recurring_result,
                amount_evidence,
            )
        )

        confidence_level = (
            get_confidence_label(
                confidence
            )
        )

        # ==============================================
        # DISPLAY MERCHANT
        # ==============================================

        merchant_name = (
            merchant_display_name(
                merchant_key
            )
        )

        transaction_ids = (
            get_transaction_ids(
                merchant_transactions
            )
        )

        # ==============================================
        # EVIDENCE
        # ==============================================

        evidence = {
            "occurrenceCount":
                len(
                    merchant_transactions
                ),

            "observedDateCount":
                recurring_result.get(
                    "observedDateCount"
                ),

            "matchingDateCount":
                recurring_result.get(
                    "matchingDateCount"
                ),

            "billingDay":
                recurring_result.get(
                    "billingDay"
                ),

            "patternCoverage":
                recurring_result.get(
                    "patternCoverage"
                ),

            "monthlyGapRatio":
                recurring_result.get(
                    "monthlyGapRatio"
                ),

            "averageIntervalDays":
                recurring_result.get(
                    "averageIntervalDays"
                ),

            "intervalStdDevDays":
                recurring_result.get(
                    "intervalStdDevDays"
                ),

            "matchingAverageIntervalDays":
                recurring_result.get(
                    "matchingAverageIntervalDays"
                ),

            "matchingIntervalStdDevDays":
                recurring_result.get(
                    "matchingIntervalStdDevDays"
                ),

            "averageAmount":
                amount_evidence[
                    "averageAmount"
                ],

            "minimumAmount":
                amount_evidence[
                    "minimumAmount"
                ],

            "maximumAmount":
                amount_evidence[
                    "maximumAmount"
                ],

            "amountStdDev":
                amount_evidence[
                    "amountStdDev"
                ],

            "amountVariancePercentage":
                amount_evidence[
                    "amountVariancePercentage"
                ],

            "amountMaxDeviationPercentage":
                amount_evidence[
                    "amountMaxDeviationPercentage"
                ],

            "isAmountConsistent":
                amount_evidence[
                    "isAmountConsistent"
                ],

            "lastSeenDate": (
                last_seen.isoformat()
                if last_seen
                else None
            ),

            "transactionIds":
                transaction_ids,
        }

        # ==============================================
        # FINAL CONTRACT
        # ==============================================

        suggestion = {
            # Explicit suggestion kind.
            "type":
                "RECURRING_PAYMENT",

            # Merchant.
            "merchant":
                merchant_name,

            "merchantKey":
                merchant_key,

            # Node-friendly amount.
            "expectedAmount":
                expected_amount,

            # FIXED or VARIABLE.
            "amountType":
                amount_type,

            # The detector only emits monthly candidates.
            "frequency":
                "MONTHLY",

            # Expected next occurrence.
            "predictedNextDate":
                predicted_next_date,

            # Relative to reference_date.
            "daysUntilDue":
                days_until_due,

            # Pattern confidence 0 → 1.
            "confidence":
                confidence,

            # Human-readable confidence.
            "confidenceLevel":
                confidence_level,

            # Ranking score 0 → 100.
            "score":
                score,

            # Explanation.
            "reason":
                build_suggestion_reason(
                    days_until_due,
                    amount_type,
                ),

            # Rich evidence for Node.
            "evidence":
                evidence,

            # ==========================================
            # BACKWARD COMPATIBILITY
            #
            # Keep these temporarily while all Node
            # callers migrate to the new contract.
            # ==========================================

            "occurrenceCount":
                len(
                    merchant_transactions
                ),

            "suggestedAmount":
                expected_amount,

            "lastSeen": (
                last_seen.isoformat()
                if last_seen
                else None
            ),

            "averageIntervalDays":
                recurring_result.get(
                    "averageIntervalDays"
                ),
        }

        suggestions.append(
            suggestion
        )

    # ==================================================
    # SORT
    #
    # 1. ranking score
    # 2. confidence
    # 3. closest due date
    # ==================================================

    def suggestion_sort_key(
        suggestion,
    ):
        score = suggestion[
            "score"
        ]

        confidence = suggestion[
            "confidence"
        ]

        days_until_due = suggestion[
            "daysUntilDue"
        ]

        if (
            days_until_due
            is None
        ):
            due_priority = -9999

        else:
            due_priority = -abs(
                days_until_due
            )

        return (
            score,
            confidence,
            due_priority,
        )

    suggestions.sort(
        key=suggestion_sort_key,
        reverse=True,
    )

    return suggestions