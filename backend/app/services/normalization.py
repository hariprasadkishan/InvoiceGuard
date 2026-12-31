"""Deterministic parsing and normalization helpers (US, European, Indian formats & dates)."""
from __future__ import annotations

import datetime as dt
import math
import re
from decimal import Decimal, InvalidOperation

_LEGAL_SUFFIXES = {
    "ltd",
    "limited",
    "inc",
    "incorporated",
    "llc",
    "llp",
    "pvt",
    "private",
    "corp",
    "corporation",
    "co",
    "company",
    "gmbh",
    "sa",
    "plc",
}

_CURRENCY_SYMBOLS: dict[str, str] = {
    "$": "USD",
    "€": "EUR",
    "£": "GBP",
    "₹": "INR",
    "¥": "JPY",
}

ZERO_DECIMAL_CURRENCIES: set[str] = {"JPY", "KRW", "VND", "CLP", "ISK"}

_MONTH_NAMES: dict[str, int] = {
    "jan": 1, "january": 1,
    "feb": 2, "february": 2,
    "mar": 3, "march": 3,
    "apr": 4, "april": 4,
    "may": 5,
    "jun": 6, "june": 6,
    "jul": 7, "july": 7,
    "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10,
    "nov": 11, "november": 11,
    "dec": 12, "december": 12,
}


def parse_decimal_amount(value: object) -> Decimal | None:
    """Parse US, European, or Indian numeric/currency strings into Decimal.

    Examples:
        '$1,234.56' -> Decimal('1234.56')
        '₹1,23,456.78' -> Decimal('123456.78')
        '1.234,56' -> Decimal('1234.56')
        '1,50' -> Decimal('1.50')
        '(42.00)' -> Decimal('-42.00')
    """
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, Decimal):
        return value if value.is_finite() else None
    if isinstance(value, int):
        return Decimal(value)
    if isinstance(value, float):
        return Decimal(str(value)) if math.isfinite(value) else None

    raw = str(value).strip()
    if not raw:
        return None

    negative = ("(" in raw and ")" in raw) or raw.startswith("-")
    cleaned = re.sub(r"[^\d.,]", "", raw)
    if not cleaned or not re.search(r"\d", cleaned):
        return None

    if "," in cleaned and "." in cleaned:
        # Whichever separator appears last is the decimal separator
        if cleaned.rfind(",") > cleaned.rfind("."):
            normalized = cleaned.replace(".", "").replace(",", ".")
        else:
            normalized = cleaned.replace(",", "")
    elif "," in cleaned:
        # Single comma followed by 1-2 digits -> European decimal; otherwise thousands grouping
        if cleaned.count(",") == 1 and re.search(r",\d{1,2}$", cleaned):
            normalized = cleaned.replace(",", ".")
        else:
            normalized = cleaned.replace(",", "")
    elif cleaned.count(".") > 1:
        # Multiple dots -> European thousands grouping (e.g. 1.234.567)
        normalized = cleaned.replace(".", "")
    else:
        normalized = cleaned

    try:
        dec = Decimal(normalized)
    except InvalidOperation:
        return None
    return -dec if negative else dec


def normalize_vendor_name(value: str | None) -> str:
    """Normalize vendor name for duplicate matching (ignores punctuation and legal suffixes)."""
    if not value:
        return ""
    tokens = re.findall(r"[a-z0-9]+", value.casefold())
    filtered = [tok for tok in tokens if tok not in _LEGAL_SUFFIXES]
    return " ".join(filtered or tokens)


def normalize_invoice_number(value: str | None) -> str:
    """Normalize invoice number by removing spaces/separators and uppercasing."""
    if not value:
        return ""
    return re.sub(r"[^A-Z0-9]", "", value.upper())


_KNOWN_CURRENCIES: set[str] = {
    "USD", "EUR", "GBP", "INR", "JPY", "KRW", "CAD", "AUD", "CHF", "SGD",
    "VND", "CLP", "ISK", "CNY", "HKD", "NZD", "ZAR", "MXN", "AED", "SAR", "BRL",
}


def detect_currency_code(value: str | None) -> str | None:
    """Detect ISO currency code from a symbol or code string."""
    if not value:
        return None
    raw = str(value).strip()
    for sym, code in _CURRENCY_SYMBOLS.items():
        if sym in raw:
            return code
    if re.search(r"\bRS\.?\b", raw, re.IGNORECASE):
        return "INR"
    match = re.search(r"\b([A-Za-z]{3})\b", raw)
    if match:
        candidate = match.group(1).upper()
        if candidate in _KNOWN_CURRENCIES:
            return candidate
    return None


def detect_currency_symbols_in_text(text: str | None) -> set[str]:
    """Return all explicit currency codes/symbols observed in an evidence excerpt."""
    if not text:
        return set()
    found: set[str] = set()
    for sym, code in _CURRENCY_SYMBOLS.items():
        if sym in text:
            found.add(code)
    if re.search(r"\bRS\.?\b", text, re.IGNORECASE):
        found.add("INR")
    for code in _KNOWN_CURRENCIES:
        if re.search(rf"\b{code}\b", text, re.IGNORECASE):
            found.add(code)
    return found


def currency_minor_unit(currency_code: str | None) -> Decimal:
    """Return the smallest unit for a currency (1 for JPY/zero-decimal, 0.01 otherwise)."""
    if currency_code and currency_code.upper() in ZERO_DECIMAL_CURRENCIES:
        return Decimal("1")
    return Decimal("0.01")


def rounding_tolerance(currency_code: str | None) -> Decimal:
    """Return strict currency-aware arithmetic rounding tolerance (2 minor units)."""
    return currency_minor_unit(currency_code) * Decimal("2")


def format_amount(value: Decimal, currency_code: str | None = None) -> str:
    """Format Decimal cleanly respecting zero-decimal currencies."""
    if currency_code and currency_code.upper() in ZERO_DECIMAL_CURRENCIES:
        return f"{value:,.0f}"
    return f"{value:,.2f}"


def _expand_year(raw_year: str) -> int:
    year = int(raw_year)
    if len(raw_year) >= 4:
        return year
    return 2000 + year if year <= 69 else 1900 + year


def _safe_date(year: int, month: int, day: int) -> dt.date | None:
    try:
        return dt.date(year, month, day)
    except ValueError:
        return None


def parse_date_interpretations(value: str | None) -> set[dt.date]:
    """Return all valid calendar date readings from a printed date string.

    Ambiguous numeric dates (e.g., 03/04/2026) return BOTH valid dates so downstream
    checks can warn instead of silently guessing locale or rejecting prematurely.
    """
    if not value:
        return set()
    text = str(value).strip()
    if not text:
        return set()

    found: set[dt.date] = set()
    month_pat = "|".join(sorted(_MONTH_NAMES, key=len, reverse=True))

    # Month-first: Dec 24, 2026 / DEC24/26
    for match in re.finditer(
        rf"(?<![A-Za-z])(?P<month>{month_pat})\.?\s*(?P<day>\d{{1,2}})(?:\s*[,./-]\s*|\s+)(?P<year>\d{{2,4}})(?!\d)",
        text,
        re.IGNORECASE,
    ):
        d = _safe_date(_expand_year(match.group("year")), _MONTH_NAMES[match.group("month").lower()], int(match.group("day")))
        if d:
            found.add(d)

    # Day-first with month name: 24 Dec 2026 / 24-December-26
    for match in re.finditer(
        rf"(?<!\d)(?P<day>\d{{1,2}})[\s,./-]+(?P<month>{month_pat})\.?[\s,./-]*(?P<year>\d{{2,4}})(?!\d)",
        text,
        re.IGNORECASE,
    ):
        d = _safe_date(_expand_year(match.group("year")), _MONTH_NAMES[match.group("month").lower()], int(match.group("day")))
        if d:
            found.add(d)

    # ISO / year-first: 2026-12-24
    for match in re.finditer(r"(?<!\d)(?P<year>\d{4})[-/.](?P<month>\d{1,2})[-/.](?P<day>\d{1,2})(?!\d)", text):
        d = _safe_date(int(match.group("year")), int(match.group("month")), int(match.group("day")))
        if d:
            found.add(d)

    # Numeric DD/MM/YYYY or MM/DD/YYYY (keep both valid readings)
    for match in re.finditer(r"(?<!\d)(?P<a>\d{1,2})[-/.](?P<b>\d{1,2})[-/.](?P<year>\d{2,4})(?!\d)", text):
        a, b = int(match.group("a")), int(match.group("b"))
        year = _expand_year(match.group("year"))
        d1 = _safe_date(year, a, b)
        d2 = _safe_date(year, b, a)
        if d1:
            found.add(d1)
        if d2:
            found.add(d2)

    return found


def dates_are_close(dates_a: set[dt.date], dates_b: set[dt.date], max_days: int = 7) -> tuple[bool, int | None]:
    """Return (is_close, min_day_diff) across possible interpretations of two dates."""
    if not dates_a or not dates_b:
        return False, None
    min_diff = min(abs((a - b).days) for a in dates_a for b in dates_b)
    return min_diff <= max_days, min_diff
