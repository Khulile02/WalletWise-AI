"""Focused checks for merchant grouping and the website-prefix fix."""

import unittest

from merchant_normalizer import normalize_merchant


class MerchantNormalizerTests(unittest.TestCase):
    def test_unknown_website_merchant_groups_with_and_without_www(self):
        # Use an unknown merchant so an existing alias cannot hide
        # a broken website-prefix expression.
        descriptions = [
            "www.example.com",
            "EXAMPLE.COM",
            "Card purchase WWW.EXAMPLE.COM 458729",
        ]

        for description in descriptions:
            with self.subTest(description=description):
                self.assertEqual(
                    normalize_merchant(description),
                    "example com",
                )

    def test_supplied_netflix_descriptions_share_one_key(self):
        descriptions = [
            "NETFLIX",
            "NETFLIX.COM",
            "NETFLIX SA",
            "NETFLIX*458729",
            "NETFLIX 123456",
            "www.netflix.com",
        ]

        for description in descriptions:
            with self.subTest(description=description):
                self.assertEqual(
                    normalize_merchant(description),
                    "netflix",
                )

    def test_other_supplied_merchant_aliases_still_work(self):
        examples = [
            ("CHECKERS", "checkers"),
            ("Checkers Sixty60", "checkers"),
            ("Pick N Pay", "pick n pay"),
            ("PICKNPAY", "pick n pay"),
            ("POS PNP 458729", "pick n pay"),
            ("TAKEALOT", "takealot"),
            ("TAKEALT", "takealot"),
            ("MCDONALDS", "mcdonalds"),
            ("MCDONLDS", "mcdonalds"),
            ("Uber Eats", "uber eats"),
            ("NANDOS", "nandos"),
        ]

        for description, expected in examples:
            with self.subTest(description=description):
                self.assertEqual(
                    normalize_merchant(description),
                    expected,
                )

    def test_alias_does_not_match_inside_an_unrelated_word(self):
        self.assertEqual(
            normalize_merchant("Netflixish"),
            "netflixish",
        )


if __name__ == "__main__":
    unittest.main()
