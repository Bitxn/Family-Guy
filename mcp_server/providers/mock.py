"""In-memory grocery store for demos and tests. It places no real orders."""

from __future__ import annotations

import itertools

from .base import Provider, ProviderError

# keyword -> (display name, unit price in minor units, e.g. cents)
CATALOG = {
    "milk": ("Milk 1 L", 180),
    "bread": ("White bread loaf", 250),
    "eggs": ("Eggs, pack of 12", 350),
    "rice": ("Rice 5 kg", 1200),
    "dal": ("Toor dal 1 kg", 300),
    "banana": ("Bananas, bunch", 120),
    "apple": ("Apples 1 kg", 400),
    "toilet paper": ("Toilet paper, 4 pack", 500),
    "water": ("Bottled water, 6 pack", 450),
    "tea": ("Tea bags, 100 count", 380),
    "chicken": ("Chicken breast 1 kg", 899),
    "potato": ("Potatoes 2 kg", 340),
}
DELIVERY_MINOR = 199


def _find(name: str):
    needle = name.strip().lower()
    for key, value in CATALOG.items():
        if key == needle or key in needle or needle in key:
            return value
    return None


class MockProvider(Provider):
    name = "mock"

    def __init__(self):
        self._ids = itertools.count(1)

    def quote(self, items: list, address: str) -> dict:
        lines, missing = [], []
        for item in items:
            found = _find(item["name"])
            if not found:
                missing.append(item["name"])
                continue
            display, unit = found
            lines.append({"name": display, "qty": item["qty"], "unit_minor": unit,
                          "line_minor": unit * item["qty"]})
        if missing:
            raise ProviderError(f"Not available at this store: {', '.join(missing)}")
        subtotal = sum(line["line_minor"] for line in lines)
        return {"lines": lines, "delivery_minor": DELIVERY_MINOR,
                "total_minor": subtotal + DELIVERY_MINOR}

    def place(self, quote: dict, address: str) -> str:
        return f"MOCK-{next(self._ids):05d}"

    def status(self, provider_order_id: str) -> str:
        return "confirmed"
