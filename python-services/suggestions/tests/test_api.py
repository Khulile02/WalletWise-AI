"""Exercise actual FastAPI validation and response serialization."""

import unittest

from fastapi.testclient import TestClient

from app import app
from test_suggestion_engine import netflix_history


class SuggestionApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)

    @classmethod
    def tearDownClass(cls):
        cls.client.close()

    def test_health(self):
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "OK")

    def test_monthly_json_request_and_existing_envelope(self):
        response = self.client.post("/suggestions", json={
            "transactions": netflix_history(),
            "referenceDate": "2026-10-27",
        })
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertTrue(body["success"])
        self.assertEqual(body["data"]["count"], 1)
        suggestion = body["data"]["suggestions"][0]
        self.assertEqual(suggestion["predictedNextDate"], "2026-10-28")
        self.assertEqual(suggestion["score"], 100)

    def test_bad_dates_are_422_before_the_engine_runs(self):
        for value in ("not-a-date", "2026-02-30", "2026-2-28", "2026-09-28T12:00:00Z"):
            with self.subTest(value=value):
                history = netflix_history()
                history[0]["date"] = value
                response = self.client.post("/suggestions", json={"transactions": history})
                self.assertEqual(response.status_code, 422)
                self.assertEqual(response.json()["detail"][0]["loc"], ["body", "transactions", 0, "date"])

    def test_bad_reference_date_is_422(self):
        response = self.client.post("/suggestions", json={
            "transactions": netflix_history(),
            "referenceDate": "2026-02-30",
        })
        self.assertEqual(response.status_code, 422)

    def test_booleans_numeric_strings_and_nonfinite_strings_are_422(self):
        for value in (True, False, "219", "NaN", "Infinity", None):
            with self.subTest(value=value):
                history = netflix_history()
                history[0]["amount"] = value
                response = self.client.post("/suggestions", json={"transactions": history})
                self.assertEqual(response.status_code, 422)

    def test_empty_list_still_uses_existing_request_validation(self):
        response = self.client.post("/suggestions", json={"transactions": []})
        self.assertEqual(response.status_code, 422)

    def test_numeric_overflow_can_be_reported_as_422_without_serialization_failure(self):
        for token in ("1e400", "NaN", "Infinity", "-Infinity"):
            with self.subTest(token=token):
                body = (
                    '{"transactions":[{"merchant":"NETFLIX","amount":'
                    + token
                    + ',"date":"2026-09-28"}]}'
                )
                response = self.client.post(
                    "/suggestions",
                    content=body,
                    headers={"Content-Type": "application/json"},
                )
                self.assertEqual(response.status_code, 422)
                self.assertEqual(
                    response.json()["detail"][0]["loc"],
                    ["body", "transactions", 0, "amount"],
                )

    def test_future_only_history_returns_a_successful_empty_result(self):
        response = self.client.post("/suggestions", json={
            "transactions": netflix_history(),
            "referenceDate": "2026-01-01",
        })
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {
            "success": True,
            "data": {"count": 0, "suggestions": []},
        })


if __name__ == "__main__":
    unittest.main()
