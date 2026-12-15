"""The seam between the order flow and a grocery store."""

from __future__ import annotations

from abc import ABC, abstractmethod


class ProviderError(Exception):
    """The store could not price, place or track an order."""


class Provider(ABC):
    name = "provider"

    @abstractmethod
    def quote(self, items: list, address: str) -> dict:
        """Price the items for delivery.

        `items` is a list of {"name": str, "qty": int}.
        Return {"lines": [{"name", "qty", "unit_minor", "line_minor"}],
                "delivery_minor": int, "total_minor": int}.
        Raise ProviderError if an item is unavailable or unknown.
        """

    @abstractmethod
    def place(self, quote: dict, address: str) -> str:
        """Place the order exactly as quoted. Return the store's order id."""

    @abstractmethod
    def status(self, provider_order_id: str) -> str:
        """Return a short status such as 'confirmed' or 'delivered'."""
