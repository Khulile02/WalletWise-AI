# ======================================================
# WALLETWISE MERCHANT NORMALIZER
#
# Converts messy bank descriptions into stable merchant
# keys used by the recurring-payment engine.
#
# Example:
#
# NETFLIX
# NETFLIX.COM
# NETFLIX SA
# NETFLIX*458729
#
# become:
#
# netflix
# ======================================================

import re


# ======================================================
# KNOWN MERCHANT ALIASES
# ======================================================

MERCHANT_ALIASES = {
    # Netflix
    "netflix": "netflix",
    "netflix com": "netflix",
    "netflix sa": "netflix",

    # Checkers
    "checkers": "checkers",
    "checkers sixty60": "checkers",
    "sixty60": "checkers",

    # Pick n Pay
    "pick n pay": "pick n pay",
    "picknpay": "pick n pay",
    "pnp": "pick n pay",

    # Takealot
    "takealot": "takealot",
    "takealt": "takealot",

    # McDonald's
    "mcdonalds": "mcdonalds",
    "mcdonlds": "mcdonalds",
    "mcdonald": "mcdonalds",

    # Uber Eats
    "uber eats": "uber eats",

    # Nando's
    "nandos": "nandos",
}


# ======================================================
# DISPLAY NAMES
# ======================================================

MERCHANT_DISPLAY_NAMES = {
    "netflix": "Netflix",
    "checkers": "Checkers",
    "pick n pay": "Pick n Pay",
    "takealot": "Takealot",
    "mcdonalds": "McDonald's",
    "uber eats": "Uber Eats",
    "nandos": "Nando's",
}


# ======================================================
# BANK NOISE
# ======================================================

BANK_NOISE_WORDS = {
    "card",
    "purchase",
    "payment",
    "pos",
    "debit",
    "visa",
    "mastercard",
}


# ======================================================
# BASIC CLEANING
# ======================================================

def clean_merchant_text(value):
    if value is None:
        return ""

    text = str(value).lower().strip()

    if not text:
        return ""

    # www.example.com -> example.com
    text = re.sub(
        r"\bwww\.",
        "",
        text,
    )

    # Replace punctuation with spaces.
    text = re.sub(
        r"[^a-z0-9]+",
        " ",
        text,
    )

    # Collapse repeated whitespace.
    text = re.sub(
        r"\s+",
        " ",
        text,
    )

    return text.strip()


# ======================================================
# REMOVE REFERENCE NUMBERS
# ======================================================

def remove_reference_numbers(text):
    words = text.split()

    cleaned_words = []

    for word in words:
        if word.isdigit():
            continue

        cleaned_words.append(word)

    return " ".join(cleaned_words)


# ======================================================
# REMOVE BANK NOISE
# ======================================================

def remove_bank_noise(text):
    words = text.split()

    cleaned_words = []

    for word in words:
        if word in BANK_NOISE_WORDS:
            continue

        cleaned_words.append(word)

    return " ".join(cleaned_words)


# ======================================================
# FIND KNOWN MERCHANT
# ======================================================

def find_known_alias(text):
    if not text:
        return None

    # Exact match first.
    if text in MERCHANT_ALIASES:
        return MERCHANT_ALIASES[text]

    # Check longer/more specific aliases first.
    aliases = sorted(
        MERCHANT_ALIASES.keys(),
        key=len,
        reverse=True,
    )

    for alias in aliases:
        pattern = (
            r"\b"
            + re.escape(alias)
            + r"\b"
        )

        if re.search(pattern, text):
            return MERCHANT_ALIASES[alias]

    return None


# ======================================================
# NORMALIZE MERCHANT
# ======================================================

def normalize_merchant(value):
    text = clean_merchant_text(value)

    if not text:
        return ""

    text = remove_reference_numbers(text)

    text = remove_bank_noise(text)

    text = re.sub(
        r"\s+",
        " ",
        text,
    ).strip()

    if not text:
        return ""

    known_alias = find_known_alias(text)

    if known_alias:
        return known_alias

    return text


# ======================================================
# DISPLAY NAME
# ======================================================

def merchant_display_name(normalized_merchant):
    if not normalized_merchant:
        return ""

    normalized_merchant = str(
        normalized_merchant
    ).strip()

    if not normalized_merchant:
        return ""

    known_display_name = MERCHANT_DISPLAY_NAMES.get(
        normalized_merchant
    )

    if known_display_name:
        return known_display_name

    return normalized_merchant.title()