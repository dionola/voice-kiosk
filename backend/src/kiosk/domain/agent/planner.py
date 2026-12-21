"""Deterministic intent planner for the local text agent.

The production agent is a Strands/Claude loop over MCP tools. This planner is
the local, credential-free fallback and the baseline for text evals. It only
emits tool inputs; it never invents prices or item ids.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from kiosk.domain.agent.nlp import (
    clean_item_phrase,
    extract_note,
    extract_quantity,
    normalize_quantity,
)
from kiosk.domain.menu.catalog import Catalog, normalize
from kiosk.domain.menu.models import MenuItem
from kiosk.domain.orders.models import OrderType

_CHECKOUT = re.compile(r"\b(?:checkout|check out|bayaran|bayad|place order|order na|tapos na)\b")
_STATUS = re.compile(r"\b(?:status|kumusta na|asan na|saan na|ready na)\b")
_CART = re.compile(r"\b(?:cart|basket|tingnan|ilan na|ano na)\b")
_REMOVE = re.compile(r"\b(?:remove|tanggalin|alisin|bawas)\b")
_TAKEOUT = re.compile(r"\b(?:take ?out|takeaway|take away|to go)\b")
_CONFIRM = re.compile(r"\b(?:confirm|confirmed|oo|opo|sige|yes)\b")
_SIZE_WORD = re.compile(r"^(?P<base>.+?)\s+(?P<size>regular|medium|large|larger)$")
_SPLIT = re.compile(r"\s*(?:,|\+|&|\band\b|\bat\b|\btapos\b)\s*")


@dataclass(frozen=True)
class AddItem:
    item_id: str
    quantity: int
    notes: str | None = None
    option_ids: tuple[str, ...] = ()


@dataclass(frozen=True)
class RemoveItem:
    item_id: str


@dataclass(frozen=True)
class ShowCart:
    pass


@dataclass(frozen=True)
class Checkout:
    order_type: OrderType = OrderType.DINE_IN


@dataclass(frozen=True)
class OrderStatus:
    pass


@dataclass(frozen=True)
class Clarify:
    query: str
    options: list[MenuItem] = field(default_factory=list)


@dataclass(frozen=True)
class Unknown:
    query: str
    suggestions: list[MenuItem] = field(default_factory=list)


Action = AddItem | RemoveItem | ShowCart | Checkout | OrderStatus | Clarify | Unknown


def _lookup(phrase: str, catalog: Catalog) -> Action:
    """Resolve one item phrase, asking when the catalog has variants."""
    cleaned = clean_item_phrase(phrase)
    if not cleaned:
        return Unknown(query=phrase, suggestions=catalog.menu.items[:3])
    candidates = catalog.search(cleaned, limit=4)
    if len(candidates) == 1:
        return AddItem(item_id=candidates[0].id, quantity=1)
    if not candidates:
        return Unknown(query=cleaned, suggestions=catalog.menu.items[:3])
    if normalize(candidates[0].name) == normalize(cleaned):
        return AddItem(item_id=candidates[0].id, quantity=1)
    return Clarify(query=cleaned, options=candidates[:3])


def _exact_item(text: str, catalog: Catalog) -> MenuItem | None:
    wanted = normalize(text)
    return next((item for item in catalog.menu.items if normalize(item.name) == wanted), None)


def _search_action(phrase: str, catalog: Catalog, quantity: int, note: str | None) -> Action:
    candidates = catalog.search(phrase, limit=4)
    if not candidates:
        return Unknown(query=phrase, suggestions=catalog.menu.items[:3])
    if len(candidates) == 1 or normalize(candidates[0].name) == normalize(phrase):
        return AddItem(item_id=candidates[0].id, quantity=quantity, notes=note)
    return Clarify(query=phrase, options=candidates[:3])


def _resolve_phrase(text: str, catalog: Catalog, quantity: int, note: str | None) -> Action:
    exact = _exact_item(text, catalog)
    if exact is not None:
        return AddItem(item_id=exact.id, quantity=quantity, notes=note)
    phrase = clean_item_phrase(text)
    if not phrase:
        return Unknown(query=text, suggestions=catalog.menu.items[:3])
    exact = _exact_item(phrase, catalog)
    if exact is not None:
        return AddItem(item_id=exact.id, quantity=quantity, notes=note)
    return _search_action(phrase, catalog, quantity, note)


def _sized(phrase: str, catalog: Catalog, quantity: int, note: str | None) -> Action | None:
    """ "coke medium" -> the Coke item with its Medium size option (drinks use size groups)."""
    match = _SIZE_WORD.match(normalize(phrase))
    if match is None:
        return None
    wanted = "large" if match["size"] == "larger" else match["size"]
    found = _resolve_phrase(match["base"], catalog, quantity, note)
    item = catalog.get_item(found.item_id) if isinstance(found, AddItem) else None
    for group_id in item.option_group_ids if item else []:
        group = catalog.menu.option_groups[group_id]
        option = next((o for o in group.options if normalize(o.name) == wanted), None)
        if group.kind == "size" and option is not None and isinstance(found, AddItem):
            return AddItem(found.item_id, quantity, note, (option.id,))
    return None


def _add_action(segment: str, catalog: Catalog) -> Action:
    note, without_note = extract_note(segment)
    exact = _exact_item(without_note, catalog)
    if exact is not None:
        return AddItem(item_id=exact.id, quantity=1, notes=note)
    quantity, without_quantity = extract_quantity(without_note)
    sized = _sized(without_quantity, catalog, quantity, note)
    if sized is not None:
        return sized
    return _resolve_phrase(without_quantity, catalog, quantity, note)


def _remove_action(text: str, catalog: Catalog) -> list[Action]:
    lookup = _lookup(_REMOVE.sub(" ", text), catalog)
    if isinstance(lookup, AddItem):
        return [RemoveItem(item_id=lookup.item_id)]
    return [lookup]


def _special(text: str, catalog: Catalog) -> list[Action] | None:
    """Commands that are not simple item additions."""
    if _CHECKOUT.search(text) or _CONFIRM.search(text):
        order_type = OrderType.TAKE_OUT if _TAKEOUT.search(text) else OrderType.DINE_IN
        return [Checkout(order_type=order_type)]
    if _STATUS.search(text):
        return [OrderStatus()]
    if _REMOVE.search(text):
        return _remove_action(text, catalog)
    if _CART.search(text) and not any(char.isdigit() for char in text):
        return [ShowCart()]
    return None


def plan(utterance: str, catalog: Catalog) -> list[Action]:
    """Turn one utterance into a short list of tool-shaped actions."""
    text = normalize_quantity(utterance)
    special = _special(text, catalog)
    if special is not None:
        return special
    segments = [segment for segment in _SPLIT.split(text) if segment.strip()]
    if not segments:
        return [ShowCart()]
    return [_add_action(segment, catalog) for segment in segments]
