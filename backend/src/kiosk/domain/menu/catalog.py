"""Menu loading and search. Kept deterministic and free of infrastructure."""

from __future__ import annotations

import json
import re
import unicodedata
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path

from kiosk.domain.menu.models import Menu, MenuItem

_ALIAS_FRAGMENTS: dict[str, list[str]] = {
    "chickenjoy": ["chickenjoy", "chicken joy"],
    "spaghetti": ["spag", "spaghetti"],
    "yumburger": ["yum", "yum burger"],
    "hotdog": ["hotdog", "hot dog"],
    "palabok": ["palabok", "pancit palabok"],
    "burger steak": ["burger steak"],
    "fries": ["fries"],
    "sundae": ["sundae"],
    "pie": ["pie"],
    "coke": ["coke", "coca cola"],
    "sprite": ["sprite"],
    "juice": ["juice"],
}

_STATION_RULES: tuple[tuple[tuple[str, ...], str], ...] = (
    (("juice", "coke", "sprite", "coffee", "tea", "water", "float"), "drinks"),
    (("chickenjoy", "fries", "nugget", "bucket"), "fry"),
    (("burger", "steak", "hotdog", "sandwich"), "grill"),
    (("spaghetti", "palabok", "pasta", "noodle"), "pasta"),
    (("sundae", "pie", "ice cream"), "dessert"),
)


def normalize(value: str) -> str:
    """Lowercase, strip accents and punctuation, collapse whitespace."""
    decomposed = unicodedata.normalize("NFKD", value)
    ascii_text = decomposed.encode("ascii", "ignore").decode("ascii")
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9 ]", " ", ascii_text.lower())).strip()


def infer_station(name: str, category_name: str) -> str:
    """Route an item to a kitchen station from its name and category."""
    haystack = f"{name} {category_name}".lower()
    for words, station in _STATION_RULES:
        if any(word in haystack for word in words):
            return station
    return "counter"


def infer_discount_eligible(name: str, category_name: str) -> bool:
    """Children's meals are excluded by BIR guidance; alcohol is excluded too."""
    haystack = f"{name} {category_name}".lower()
    return not any(word in haystack for word in ("kiddie", "kids", "beer", "wine"))


def build_aliases(name: str) -> list[str]:
    """Return a small, deterministic alias set for search and the agent."""
    normalized_name = normalize(name)
    aliases = {normalized_name}
    for fragment, extra in _ALIAS_FRAGMENTS.items():
        if fragment in normalized_name:
            aliases.update(extra)
    return sorted(alias for alias in aliases if alias)


def enrich_menu(menu: Menu) -> Menu:
    """Add derived fields (aliases, station, discount eligibility) to items."""
    category_names = {category.id: category.name for category in menu.categories}
    enriched: list[MenuItem] = []
    for item in menu.items:
        category_name = category_names.get(item.category_id, "")
        enriched.append(
            item.model_copy(
                update={
                    "aliases": build_aliases(item.name),
                    "station": infer_station(item.name, category_name),
                    "discount_eligible": infer_discount_eligible(item.name, category_name),
                }
            )
        )
    return menu.model_copy(update={"items": enriched})


@dataclass(frozen=True)
class Catalog:
    """An immutable menu snapshot for one branch."""

    menu: Menu

    @classmethod
    def from_file(cls, path: Path) -> Catalog:
        """Load and enrich the committed menu JSON."""
        payload = json.loads(path.read_text(encoding="utf-8"))
        return cls(menu=enrich_menu(Menu.model_validate(payload)))

    @classmethod
    def from_menu(cls, menu: Menu) -> Catalog:
        """Build a catalog from an in-memory menu (tests, admin publish)."""
        return cls(menu=enrich_menu(menu))

    @property
    def items_by_id(self) -> dict[str, MenuItem]:
        """Index items by id."""
        return {item.id: item for item in self.menu.items}

    def get_item(self, item_id: str) -> MenuItem | None:
        """Return one item or None."""
        return self.items_by_id.get(item_id)

    def search(self, query: str, limit: int = 5) -> list[MenuItem]:
        """Rank items by alias/name token overlap. Ambiguity is intentional."""
        wanted = set(normalize(query).split())
        if not wanted:
            return []
        scored: list[tuple[int, MenuItem]] = []
        for item in self.menu.items:
            haystack = normalize(" ".join([item.name, *item.aliases]))
            tokens = set(haystack.split())
            score = len(wanted & tokens)
            if normalize(item.name) in normalize(query):
                score += 2
            if score:
                scored.append((score, item))
        scored.sort(key=lambda pair: (-pair[0], pair[1].sequence, pair[1].name))
        return [item for _, item in scored[:limit]]

    def iter_items(self) -> Iterable[MenuItem]:
        """Iterate items in menu order."""
        return iter(self.menu.items)
