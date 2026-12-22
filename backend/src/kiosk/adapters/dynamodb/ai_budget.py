"""The kiosk's own monthly AI budget, in dollars.

Chat and voice add what each paid call cost to one DynamoDB counter per calendar month. Once the
total reaches the limit, chat falls back to the built-in order parser and voice is switched off
until the next month, or until the limit is raised (`scripts/ai_budget.py`).

Costs are estimates from token counts, seconds of audio and list prices, so the AWS budget action
stays as the outer guard.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

from kiosk.adapters.clock import Clock
from kiosk.config import Settings

logger = logging.getLogger(__name__)

MICROS = 1_000_000  # dollars are stored as whole millionths, so DynamoDB adds them exactly
TRANSCRIBE_MIN_SECONDS = 15  # Amazon Transcribe bills at least 15 seconds per request
PCM_BYTES_PER_SECOND = 32_000  # 16 kHz, 16-bit, mono


@dataclass(frozen=True)
class BudgetStatus:
    month: str
    limit_usd: float
    spent_usd: float
    by_feature: dict[str, float]

    @property
    def available(self) -> bool:
        return self.spent_usd < self.limit_usd


class AiBudget:
    """Reads and adds to this month's AI spending."""

    def __init__(self, table: Any, settings: Settings, clock: Clock) -> None:
        self._table = table
        self._settings = settings
        self._clock = clock
        self._pk = f"BRANCH#{settings.branch_id}#AI_BUDGET"

    def month(self) -> str:
        zone = ZoneInfo(self._settings.business_timezone)
        return self._clock.now().astimezone(zone).strftime("%Y-%m")

    def _item(self, sk: str) -> dict[str, Any]:
        response = self._table.get_item(Key={"PK": self._pk, "SK": sk}, ConsistentRead=True)
        return dict(response.get("Item") or {})

    def status(self) -> BudgetStatus:
        month = self.month()
        saved = self._item("LIMIT").get("limitMicros")
        limit = self._settings.ai_monthly_budget_usd if saved is None else float(saved) / MICROS
        used = self._item(f"MONTH#{month}")
        by_feature = {
            key.removeprefix("cost_"): float(value) / MICROS
            for key, value in used.items()
            if key.startswith("cost_")
        }
        return BudgetStatus(month, limit, sum(by_feature.values()), by_feature)

    def available(self) -> bool:
        """False once the budget is used up, and also when it cannot be read."""
        try:
            return self.status().available
        except Exception:
            logger.exception("AI budget could not be read; AI is off for this request")
            return False

    def _add(self, feature: str, usd: float) -> None:
        self._table.update_item(
            Key={"PK": self._pk, "SK": f"MONTH#{self.month()}"},
            UpdateExpression="ADD #cost :cost",
            ExpressionAttributeNames={"#cost": f"cost_{feature}"},
            ExpressionAttributeValues={":cost": Decimal(round(usd * MICROS))},
        )

    def record_chat(self, input_tokens: int, output_tokens: int) -> None:
        self._add(
            "chat",
            (
                input_tokens * self._settings.agent_price_input_per_mtok
                + output_tokens * self._settings.agent_price_output_per_mtok
            )
            / 1_000_000,
        )

    def record_voice(self, audio_bytes: int) -> None:
        seconds = max(audio_bytes / PCM_BYTES_PER_SECOND, TRANSCRIBE_MIN_SECONDS)
        self._add("voice", seconds * self._settings.voice_price_per_second)

    def set_limit(self, usd: float) -> None:
        if not 0 <= usd <= 1000:  # written this way round so NaN is refused too
            raise ValueError("The monthly AI budget must be between 0 and 1000 dollars")
        self._table.put_item(
            Item={"PK": self._pk, "SK": "LIMIT", "limitMicros": Decimal(round(usd * MICROS))}
        )
