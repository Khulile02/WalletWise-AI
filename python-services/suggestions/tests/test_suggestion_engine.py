"""Regression checks for eligibility, response fields, and calendar anchors."""

from copy import deepcopy
from datetime import date, datetime
import unittest

from suggestion_engine import generate_suggestions


def netflix_history():
    return [
        {"merchant": merchant, "amount": 219, "date": transaction_date}
        for merchant, transaction_date in (
            ("NETFLIX", "2026-06-28"),
            ("NETFLIX.COM", "2026-07-28"),
            ("NETFLIX SA", "2026-08-28"),
            ("NETFLIX*458729", "2026-09-28"),
        )
    ]


class SuggestionEngineTests(unittest.TestCase):
    def test_original_monthly_example_and_complete_response(self):
        self.assertEqual(
            generate_suggestions(netflix_history(), "2026-10-27"),
            [{
                "merchant": "Netflix",
                "merchantKey": "netflix",
                "occurrenceCount": 4,
                "suggestedAmount": 219.0,
                "score": 100,
                "confidence": "STRONG",
                "frequency": "MONTHLY",
                "lastSeen": "2026-09-28",
                "averageIntervalDays": 30.7,
                "predictedNextDate": "2026-10-28",
                "daysUntilDue": 1,
                "reason": "Usually occurs monthly and is due soon.",
            }],
        )

    def test_future_rows_cannot_change_an_as_of_result(self):
        history = netflix_history()
        future = {"merchant": "NETFLIX", "amount": 999, "date": "2027-01-28"}
        self.assertEqual(
            generate_suggestions(history + [future], "2026-10-27"),
            generate_suggestions(history, "2026-10-27"),
        )
        self.assertEqual(generate_suggestions([future] * 3, "2026-10-27"), [])

    def test_invalid_dates_reject_the_history_instead_of_scoring_it(self):
        history = netflix_history()
        history[0]["date"] = "2026-02-30"
        with self.assertRaisesRegex(ValueError, r"transactions\[0\]\.date"):
            generate_suggestions(history, "2026-10-27")

    def test_bad_amounts_and_non_dictionary_rows_are_rejected(self):
        for value in (True, False, "219", None, float("nan"), float("inf")):
            with self.subTest(amount=value):
                history = netflix_history()
                history[0]["amount"] = value
                with self.assertRaises(ValueError):
                    generate_suggestions(history, "2026-10-27")
        with self.assertRaises(ValueError):
            generate_suggestions([None], "2026-10-27")

    def test_python_date_objects_and_no_mutation(self):
        history = netflix_history()
        history[0]["date"] = date(2026, 6, 28)
        history[1]["date"] = datetime(2026, 7, 28, 12, 30)
        original = deepcopy(history)
        result = generate_suggestions(history, datetime(2026, 10, 27, 10, 15))
        self.assertEqual(result[0]["predictedNextDate"], "2026-10-28")
        self.assertEqual(history, original)

    def test_signed_outflows_still_use_positive_suggested_amount(self):
        history = netflix_history()
        for transaction in history:
            transaction["amount"] = -219
        self.assertEqual(
            generate_suggestions(history, "2026-10-27")[0]["suggestedAmount"],
            219.0,
        )

    def test_month_end_fix_reaches_the_final_suggestion(self):
        history = [
            {"merchant": "NETFLIX", "amount": 219, "date": transaction_date}
            for transaction_date in ("2025-12-31", "2026-01-31", "2026-02-28")
        ]
        result = generate_suggestions(history, "2026-03-01")[0]
        self.assertEqual(result["frequency"], "MONTHLY")
        self.assertEqual(result["predictedNextDate"], "2026-03-31")

    def test_empty_history_and_unknown_merchants(self):
        self.assertEqual(generate_suggestions([], "2026-10-27"), [])
        self.assertEqual(generate_suggestions(None, "2026-10-27"), [])
        history = netflix_history()
        for transaction in history:
            transaction["merchant"] = None
        self.assertEqual(generate_suggestions(history, "2026-10-27"), [])


if __name__ == "__main__":
    unittest.main()
