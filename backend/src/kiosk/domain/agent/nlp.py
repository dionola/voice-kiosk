"""Deterministic Taglish pre-processing for the local agent.

The model (Bedrock in AWS) gets both the original and this normalised text.
Numbers become digits so quantity parsing stays in one place.
"""

from __future__ import annotations

import re

from kiosk.domain.menu.catalog import normalize

_NUMBERS = {
    "isang": 1,
    "isa": 1,
    "dalawang": 2,
    "dalawa": 2,
    "tatlong": 3,
    "tatlo": 3,
    "apat na": 4,
    "apat": 4,
    "limang": 5,
    "lima": 5,
    "anim na": 6,
    "anim": 6,
    "pitong": 7,
    "pito": 7,
    "walong": 8,
    "walo": 8,
    "siyam na": 9,
    "siyam": 9,
    "sampung": 10,
    "sampu": 10,
}

_NOTES = {
    "sibuyas": "no onions",
    "onions": "no onions",
    "onion": "no onions",
    "gravy": "no gravy",
    "rice": "no rice",
    "cheese": "no cheese",
    "ice": "no ice",
    "drink": "no drink",
    "sabaw": "no sauce",
    "sauce": "no sauce",
}

_NOTE_PATTERN = re.compile(r"\b(?:walang|without|no)\s+([a-z]+)\b")
_NUMBER_PATTERN = re.compile(r"\b(\d{1,2})\b")
_FILLERS = re.compile(
    r"\b(?:please|po|paki|order|add|addin|gusto|ko|ng|na|isang|isa|ang|mga|"
    r"yung|iyong|nang|sa|with|may|para|the|nga|naman|lang|rin|din)\b"
)


def normalize_quantity(text: str) -> str:
    """Replace Filipino number words with digits (longest phrase first)."""
    normalised = normalize(text)
    for word in sorted(_NUMBERS, key=len, reverse=True):
        normalised = re.sub(rf"\b{re.escape(word)}\b", str(_NUMBERS[word]), normalised)
    return normalised


def extract_note(text: str) -> tuple[str | None, str]:
    """Pull a 'walang sibuyas' style note out of the utterance."""
    match = _NOTE_PATTERN.search(text)
    if match is None:
        return None, text
    ingredient = match.group(1)
    note = _NOTES.get(ingredient, f"no {ingredient}")
    return note, _NOTE_PATTERN.sub(" ", text)


def extract_quantity(text: str) -> tuple[int, str]:
    """Return the first explicit quantity and the text without it."""
    match = _NUMBER_PATTERN.search(text)
    if match is None:
        return 1, text
    return int(match.group(1)), _NUMBER_PATTERN.sub(" ", text, count=1)


def clean_item_phrase(text: str) -> str:
    """Drop filler words so the catalog search sees only the item name."""
    return " ".join(_FILLERS.sub(" ", text).split())
