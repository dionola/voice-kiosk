"""The event emitted when an order changes."""

from datetime import datetime

from pydantic import Field

from kiosk.domain.base import CamelModel


class OrderEventEnvelope(CamelModel):
    event_id: str
    event_type: str
    occurred_at: datetime
    correlation_id: str
    branch_id: str
    order_id: str
    order_number: str
    previous_status: str | None = None
    status: str
    previous_payment_status: str | None = None
    payment_status: str
    version: int = Field(ge=1)

    def detail(self) -> dict[str, object]:
        """EventBridge detail: JSON-safe, camelCase."""
        return self.model_dump(mode="json", by_alias=True)
