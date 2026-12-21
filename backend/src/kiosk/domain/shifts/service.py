"""Shift lifecycle and X/Z cash reconciliation."""

from __future__ import annotations

from kiosk.adapters.clock import Clock, business_date
from kiosk.adapters.ids import new_id
from kiosk.domain.errors import ConflictError, NotFoundError
from kiosk.domain.orders.models import Order, OrderStatus, PaymentStatus
from kiosk.domain.orders.service import OrderService
from kiosk.domain.ports import ShiftStore
from kiosk.domain.shifts.models import Shift, ShiftStatus, ShiftSummary


def _cash_split(order: Order) -> tuple[int, int]:
    cash = sum(payment.amount for payment in order.payments if payment.method.value == "cash")
    digital = sum(payment.amount for payment in order.payments if payment.method.value != "cash")
    return cash, digital


class ShiftService:
    def __init__(
        self,
        store: ShiftStore,
        orders: OrderService,
        clock: Clock,
        branch_id: str,
        timezone_name: str,
    ) -> None:
        self._store = store
        self._orders = orders
        self._clock = clock
        self._branch_id = branch_id
        self._timezone = timezone_name

    def current(self) -> Shift | None:
        shift = self._store.get_current()
        if shift is None or shift.status is not ShiftStatus.OPEN:
            return None
        return shift

    def _open_shift(self) -> Shift:
        shift = self.current()
        if shift is None:
            raise NotFoundError("No open shift")
        return shift

    def open(self, opening_float: int, actor_id: str) -> Shift:
        if self.current() is not None:
            raise ConflictError("A shift is already open")
        now = self._clock.now()
        shift = Shift(
            id=new_id("shift"),
            branch_id=self._branch_id,
            opened_at=now,
            opened_by=actor_id,
            opening_float=opening_float,
        )
        self._store.open(shift)
        return shift

    def _window_orders(self, shift: Shift) -> list[Order]:
        day = business_date(shift.opened_at, self._timezone)
        return [
            order
            for order in self._orders.list_by_day(day)
            if order.created_at >= shift.opened_at and order.status is not OrderStatus.CANCELLED
        ]

    def summary(self, shift: Shift) -> ShiftSummary:
        orders = self._window_orders(shift)
        cash = sum(_cash_split(order)[0] for order in orders)
        digital = sum(_cash_split(order)[1] for order in orders)
        refunds = sum(
            order.pricing.total
            for order in orders
            if order.payment_status is PaymentStatus.REFUNDED
        )
        return ShiftSummary(
            shift=shift,
            order_count=len(orders),
            gross_sales=sum(order.pricing.total for order in orders),
            cash_sales=cash - refunds,
            digital_sales=digital,
        )

    def summary_for(self, shift_id: str) -> ShiftSummary:
        shift = self._store.get(shift_id)
        if shift is None:
            raise NotFoundError("Shift not found")
        return self.summary(shift)

    def close(self, counted_cash: int, actor_id: str) -> Shift:
        shift = self._open_shift()
        summary = self.summary(shift)
        expected = shift.opening_float + summary.cash_sales
        closed = shift.model_copy(
            update={
                "status": ShiftStatus.CLOSED,
                "closed_at": self._clock.now(),
                "closed_by": actor_id,
                "counted_cash": counted_cash,
                "expected_cash": expected,
                "variance": counted_cash - expected,
            }
        )
        self._store.close(closed)
        return closed
