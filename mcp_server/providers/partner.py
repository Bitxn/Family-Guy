"""Adapter seam for an official, contracted ordering API.

Zepto and Pronto do not publish a public ordering API, so this adapter does not
call either of them. It is the place a real partner integration plugs in, once
you have a signed agreement and credentials.

It deliberately does not scrape store apps, reuse app login tokens, or drive
checkout screens. Those break store terms and put family payment details at risk.
"""

from __future__ import annotations

from .base import Provider, ProviderError


class PartnerAPIProvider(Provider):
    name = "partner"

    def __init__(self, base_url: str | None, api_key: str | None):
        if not base_url or not api_key:
            raise ProviderError(
                "The partner store is not configured. Set CARECIRCLE_PARTNER_URL and CARECIRCLE_PARTNER_KEY "
                "after signing an official partner agreement with the store.")
        self.base_url = base_url
        self.api_key = api_key

    def quote(self, items: list, address: str) -> dict:
        raise ProviderError("The partner adapter has no implementation yet.")

    def place(self, quote: dict, address: str) -> str:
        raise ProviderError("The partner adapter has no implementation yet.")

    def status(self, provider_order_id: str) -> str:
        raise ProviderError("The partner adapter has no implementation yet.")
