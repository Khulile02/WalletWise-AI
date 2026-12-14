"""Run from this directory with: python -m unittest test_recurring -v"""

import copy
import unittest
from datetime import date, datetime, timezone

from date_utils import parse_date
from recurring import add_one_month, calculate_intervals, detect_monthly_pattern


def transactions_on(*dates):
    return [
        {"merchant": "NETFLIX", "amount": 219, "date": value}
        for value in dates
    ]


class DateParserTests(unittest.TestCase):
    def test_accepts_iso_dates_and_deliberate_python_date_types(self):
        expected = date(2026, 9, 28)
        for value in (
            "2026-09-28",
            expected,
            datetime(2026, 9, 28, 14, 30),
            datetime(2026, 9, 28, 23, 30, tzinfo=timezone.utc),
        ):
            with self.subTest(value=value):
                parsed = parse_date(value)
                self.assertEqual(parsed, expected)
                self.assertIs(type(parsed), date)

    def test_rejects_invalid_values_and_non_exact_date_strings(self):
        for value in (
            None, "", False, 20260928, [], {},
            "2026-9-28", "20260928", "2026-09-28T10:00:00",
            " 2026-09-28", "2026-09-28\n", "2026-02-29",
            "2026-02-30", "2026-13-01", "0000-01-01",
        ):
            with self.subTest(value=value):
                self.assertIsNone(parse_date(value))

    def test_accepts_real_leap_day(self):
        self.assertEqual(parse_date("2028-02-29"), date(2028, 2, 29))


class CalendarHelperTests(unittest.TestCase):
    def test_calculates_actual_day_intervals(self):
        self.assertEqual(
            calculate_intervals([
                date(2026, 6, 28), date(2026, 7, 28), date(2026, 8, 28),
            ]),
            [30, 31],
        )

    def test_moves_calendar_month_and_preserves_explicit_anchor(self):
        cases = (
            (date(2026, 1, 31), None, date(2026, 2, 28)),
            (date(2028, 1, 31), None, date(2028, 2, 29)),
            (date(2026, 2, 28), 31, date(2026, 3, 31)),
            (date(2026, 2, 28), 30, date(2026, 3, 30)),
            (date(2026, 2, 28), 28, date(2026, 3, 28)),
            (date(2026, 12, 28), None, date(2027, 1, 28)),
        )
        for observed, anchor, expected in cases:
            with self.subTest(observed=observed, anchor=anchor):
                self.assertEqual(add_one_month(observed, anchor), expected)

    def test_rejects_invalid_billing_day(self):
        for anchor in (0, 32, True, 28.5, "28"):
            with self.subTest(anchor=anchor):
                with self.assertRaises(ValueError):
                    add_one_month(date(2026, 9, 28), anchor)


class MonthlyPatternTests(unittest.TestCase):
    def test_regular_monthly_series_keeps_existing_response_shape(self):
        result = detect_monthly_pattern(transactions_on(
            "2026-06-28", "2026-07-28", "2026-08-28", "2026-09-28",
        ))
        self.assertEqual(result, {
            "isMonthly": True,
            "averageIntervalDays": 30.7,
            "predictedNextDate": "2026-10-28",
        })

    def test_recovers_billing_day_after_short_month(self):
        cases = (
            (("2025-12-31", "2026-01-31", "2026-02-28"), "2026-03-31"),
            (("2025-12-30", "2026-01-30", "2026-02-28"), "2026-03-30"),
            (("2027-12-31", "2028-01-31", "2028-02-29"), "2028-03-31"),
        )
        for history, prediction in cases:
            with self.subTest(history=history):
                result = detect_monthly_pattern(transactions_on(*history))
                self.assertTrue(result["isMonthly"])
                self.assertEqual(result["predictedNextDate"], prediction)

    def test_fixed_28th_is_not_reinterpreted_as_month_end(self):
        result = detect_monthly_pattern(transactions_on(
            "2025-12-28", "2026-01-28", "2026-02-28",
        ))
        self.assertEqual(result["predictedNextDate"], "2026-03-28")

    def test_four_week_cycle_is_not_calendar_monthly(self):
        result = detect_monthly_pattern(transactions_on(
            "2026-01-01", "2026-01-29", "2026-02-26", "2026-03-26",
        ))
        self.assertFalse(result["isMonthly"])
        self.assertEqual(result["averageIntervalDays"], 28.0)
        self.assertIsNone(result["predictedNextDate"])

    def test_requires_three_distinct_observation_dates(self):
        for history in (
            (),
            ("2026-06-28",),
            ("2026-06-28", "2026-07-28"),
            ("2026-06-28", "2026-07-28", "2026-07-28"),
        ):
            with self.subTest(history=history):
                self.assertEqual(detect_monthly_pattern(transactions_on(*history)), {
                    "isMonthly": False,
                    "averageIntervalDays": None,
                    "predictedNextDate": None,
                })

    def test_sorts_dates_and_skips_invalid_values(self):
        result = detect_monthly_pattern(transactions_on(
            datetime(2026, 8, 28, 12, 0),
            "invalid",
            date(2026, 6, 28),
            None,
            "2026-07-28",
        ))
        self.assertTrue(result["isMonthly"])
        self.assertEqual(result["predictedNextDate"], "2026-09-28")

    def test_duplicate_timing_evidence_does_not_mutate_transactions(self):
        history = transactions_on(
            "2026-06-28", "2026-07-28", "2026-08-28", "2026-08-28",
        )
        original = copy.deepcopy(history)
        result = detect_monthly_pattern(history)
        self.assertTrue(result["isMonthly"])
        self.assertEqual(result["averageIntervalDays"], 30.5)
        self.assertEqual(history, original)
        self.assertEqual(len(history), 4)

    def test_last_unmatched_charge_does_not_move_billing_day(self):
        result = detect_monthly_pattern(transactions_on(
            "2026-01-28", "2026-02-28", "2026-03-28", "2026-03-29",
        ))
        self.assertTrue(result["isMonthly"])
        self.assertEqual(result["predictedNextDate"], "2026-04-28")
        # Analytics still describes all distinct dates, including the extra charge.
        self.assertEqual(result["averageIntervalDays"], 20.0)

    def test_rejects_pattern_with_too_many_unmatched_dates(self):
        result = detect_monthly_pattern(transactions_on(
            "2026-01-28", "2026-02-28", "2026-03-28",
            "2026-03-29", "2026-04-02",
        ))
        self.assertFalse(result["isMonthly"])

    def test_one_missing_month_is_allowed_with_enough_monthly_evidence(self):
        result = detect_monthly_pattern(transactions_on(
            "2026-01-28", "2026-02-28", "2026-03-28",
            "2026-04-28", "2026-06-28",
        ))
        self.assertTrue(result["isMonthly"])
        self.assertEqual(result["predictedNextDate"], "2026-07-28")

    def test_rejects_too_many_missing_months_and_yearly_payments(self):
        for history in (
            ("2026-01-28", "2026-02-28", "2026-04-28", "2026-05-28"),
            ("2024-01-28", "2025-01-28", "2026-01-28"),
        ):
            with self.subTest(history=history):
                self.assertFalse(
                    detect_monthly_pattern(transactions_on(*history))["isMonthly"]
                )

    def test_does_not_roll_an_old_prediction_forward_to_today(self):
        result = detect_monthly_pattern(transactions_on(
            "2020-01-28", "2020-02-28", "2020-03-28",
        ))
        self.assertEqual(result["predictedNextDate"], "2020-04-28")

    def test_unrepresentable_next_month_does_not_crash_detector(self):
        result = detect_monthly_pattern(transactions_on(
            "9999-10-31", "9999-11-30", "9999-12-31",
        ))
        self.assertTrue(result["isMonthly"])
        self.assertIsNone(result["predictedNextDate"])


if __name__ == "__main__":
    unittest.main()
