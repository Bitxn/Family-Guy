"""Reads the people and tasks from a CareCircle backup file (the JSON from Export backup)."""

from __future__ import annotations

import json
from pathlib import Path


class Household:
    def __init__(self, backup_path=None):
        if backup_path:
            data = json.loads(Path(backup_path).read_text())
        else:
            data = {}
        self.elders = data.get("elders", [])
        self.needs = data.get("needs", [])

    def find_elder(self, name: str) -> dict:
        query = (name or "").strip().lower()
        if not query:
            raise LookupError("Say which person the order is for.")
        matches = [e for e in self.elders
                   if e["name"].lower() == query or e["name"].lower().split()[0] == query]
        if not matches:
            raise LookupError(f"No one called '{name}' is in the CareCircle data.")
        if len(matches) > 2:
            raise LookupError(f"'{name}' matches more than one person. Use the full name.")
        return matches[0]

    def elder_name(self, elder_id: str) -> str:
        return next((e["name"] for e in self.elders if e["id"] == elder_id), "Unknown")

    def open_grocery_needs(self, elder_id: str | None = None) -> list:
        return [n for n in self.needs
                if n.get("category") == "grocery" and not n.get("done")
                and (elder_id is None or n.get("elderId") == elder_id)]
