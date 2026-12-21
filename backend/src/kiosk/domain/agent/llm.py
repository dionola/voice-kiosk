"""Model-driven ordering agent: Amazon Bedrock Converse with tool use.

The model never sets prices or ids it did not get from a tool. Every tool call is validated against
the live menu and the same cart service the UI uses. Calls are first planned against an in-memory
copy of the cart (so the voice screen can preview them), then applied once the customer confirms.
"""

from __future__ import annotations

import json
import re
import threading
import time
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any, ClassVar

import boto3

from kiosk.domain.agent.llm_prompt import SYSTEM, TOOLS
from kiosk.domain.errors import DomainError
from kiosk.domain.menu.catalog import Catalog
from kiosk.domain.menu.models import MenuItem
from kiosk.domain.menu.options import resolve_options
from kiosk.domain.orders.commands import CreateOrder
from kiosk.domain.orders.models import OrderSource, OrderType

if TYPE_CHECKING:
    from kiosk.domain.agent.service import AgentOutcome, AgentService, PreviewItem
    from kiosk.domain.cart.service import CartService
    from kiosk.domain.orders.service import OrderService

MAX_TURNS = 8
_WORDS = {
    "one": "1",
    "two": "2",
    "three": "3",
    "four": "4",
    "five": "5",
    "six": "6",
    "eight": "8",
    "isang": "1",
    "dalawang": "2",
    "tatlong": "3",
    "apat": "4",
}
_PIECE = re.compile(r"\b(?:pieces?|pcs?|pc\.)\b", re.I)
PLAN_TTL_SECONDS = 120


@dataclass
class _Line:
    ref: str
    item_id: str
    name: str
    quantity: int
    option_ids: list[str]
    option_names: list[str]
    notes: str | None


@dataclass
class _Plan:
    ops: list[dict[str, Any]] = field(default_factory=list)
    preview: list[PreviewItem] = field(default_factory=list)
    text: str = ""
    clarification: list[MenuItem] = field(default_factory=list)
    checkout: OrderType | None = None


class _ToolRun:
    """Executes tool calls against an in-memory copy of the cart."""

    def __init__(self, catalog: Catalog, lines: list[_Line], preview_cls: type) -> None:
        self.catalog = catalog
        self.sim = lines
        self.plan = _Plan()
        self._preview = preview_cls
        self._counter = 0

    def _item(self, item_id: str) -> MenuItem:
        item = self.catalog.get_item(item_id)
        if item is None:
            raise ValueError(f'Unknown itemId "{item_id}". Use ids from search_menu.')
        return item

    def _line(self, ref: str) -> _Line:
        for line in self.sim:
            if line.ref == ref:
                return line
        raise ValueError(f'Unknown lineId "{ref}". Use a lineId from the cart.')

    def _groups(self, item: MenuItem) -> list[dict[str, Any]]:
        groups = self.catalog.menu.option_groups
        return [
            {
                "id": gid,
                "name": groups[gid].name,
                "required": groups[gid].required,
                "options": [
                    {"id": o.id, "name": o.name, "extraPesos": o.price_delta / 100}
                    for o in groups[gid].options
                ],
            }
            for gid in item.option_group_ids
            if gid in groups
        ]

    def _summary(self, item: MenuItem) -> dict[str, Any]:
        return {
            "id": item.id,
            "name": item.name,
            "category": item.category_id,
            "pricePesos": item.price / 100,
            "optionGroups": self._groups(item),
        }

    def _names(self, item: MenuItem, option_ids: list[str]) -> list[str]:
        known = {
            o.id: o.name
            for gid in item.option_group_ids
            for o in self.catalog.menu.option_groups[gid].options
        }
        return [known.get(oid, oid) for oid in option_ids]

    def cart_for_model(self, detail: bool = False) -> list[dict[str, Any]]:
        out = []
        for line in self.sim:
            row: dict[str, Any] = {
                "lineId": line.ref,
                "itemId": line.item_id,
                "name": line.name,
                "quantity": line.quantity,
                "selectedOptions": line.option_names,
                "selectedOptionIds": line.option_ids,
                "notes": line.notes,
            }
            if detail:
                row["canBeModifiedWith"] = self._groups(self._item(line.item_id))
            out.append(row)
        return out

    def run(self, name: str, args: dict[str, Any]) -> Any:
        handler = getattr(self, f"_t_{name}", None)
        if handler is None:
            raise ValueError(f"Unknown tool {name}")
        return handler(args)

    def _t_search_menu(self, args: dict[str, Any]) -> Any:
        query, category = str(args.get("query") or ""), args.get("category")
        query = " ".join(_WORDS.get(w.lower(), w) for w in _PIECE.sub("pc", query).split())
        query = re.sub(
            r"chicken\s+joy", "chickenjoy", query, flags=re.I
        )  # speech-to-text splits the brand word
        query = _PIECE.sub("pc", query)  # "2 piece" -> "2 pc", the way the menu spells it
        items = self.catalog.search(query, 8) if query.strip() else []
        if category:
            items = (
                [i for i in items if i.category_id == category]
                if query.strip()
                else [i for i in self.catalog.iter_items() if i.category_id == category][:12]
            )
        return {"items": [self._summary(i) for i in items if i.available][:8]}

    def _validated(self, item: MenuItem, option_ids: list[str]) -> list[str]:
        return [o.id for o in resolve_options(item, self.catalog.menu.option_groups, option_ids)]

    def _t_add_item(self, args: dict[str, Any]) -> Any:
        item = self._item(str(args.get("itemId") or ""))
        qty = min(20, max(1, int(args.get("quantity") or 1)))
        options = self._validated(item, [str(o) for o in args.get("optionIds") or []])
        notes = str(args["notes"])[:80] if args.get("notes") else None
        self._counter += 1
        ref = f"new-{self._counter}"
        names = self._names(item, options)
        self.sim.append(_Line(ref, item.id, item.name, qty, options, names, notes))
        self.plan.ops.append(
            {
                "t": "add",
                "ref": ref,
                "item_id": item.id,
                "quantity": qty,
                "option_ids": options,
                "notes": notes,
            }
        )
        self.plan.preview.append(
            self._preview(
                action="add",
                item_id=item.id,
                name=item.name,
                quantity=qty,
                notes=notes,
                options=names,
            )
        )
        return {"ok": True, "lineId": ref, "cart": self.cart_for_model()}

    def _t_update_line(self, args: dict[str, Any]) -> Any:
        line = self._line(str(args.get("lineId") or ""))
        item = self._item(line.item_id)
        op: dict[str, Any] = {"t": "update", "ref": line.ref}
        if args.get("quantity") is not None:
            line.quantity = op["quantity"] = min(20, max(1, int(args["quantity"])))
        if isinstance(args.get("optionIds"), list):
            line.option_ids = op["option_ids"] = self._validated(
                item, [str(o) for o in args["optionIds"]]
            )
            line.option_names = self._names(item, line.option_ids)
        if "notes" in args:
            line.notes = op["notes"] = str(args["notes"])[:80] if args["notes"] else None
        self.plan.ops.append(op)
        self.plan.preview.append(
            self._preview(
                action="change",
                item_id=item.id,
                name=item.name,
                quantity=line.quantity,
                notes=line.notes,
                options=line.option_names,
            )
        )
        return {"ok": True, "cart": self.cart_for_model()}

    def _t_remove_line(self, args: dict[str, Any]) -> Any:
        line = self._line(str(args.get("lineId") or ""))
        self.sim.remove(line)
        self.plan.ops.append({"t": "remove", "ref": line.ref})
        self.plan.preview.append(
            self._preview(action="remove", item_id=line.item_id, name=line.name, quantity=0)
        )
        return {"ok": True, "cart": self.cart_for_model()}

    def _t_ask_clarification(self, args: dict[str, Any]) -> Any:
        found = [self.catalog.get_item(str(i)) for i in args.get("itemIds") or []]
        self.plan.clarification = [i for i in found if i][:4]
        return {"ok": True}

    def _t_checkout(self, args: dict[str, Any]) -> Any:
        self.plan.checkout = (
            OrderType.TAKE_OUT if args.get("orderType") == "take-out" else OrderType.DINE_IN
        )
        return {
            "ok": True,
            "note": "Waiting for the customer to confirm. Tell them the order is ready to place.",
        }


def _describe(item: PreviewItem) -> str:
    extras = [*item.options, *([item.notes] if item.notes else [])]
    base = f"{item.quantity} x {item.name}" if item.quantity > 1 else item.name
    return f"{base} ({', '.join(extras)})" if extras else base


def _summarize(plan: _Plan) -> str:
    """What happened, in the server's words; the model's text is used only if nothing changed."""
    parts = []
    for action, verb in (("add", "Added"), ("change", "Updated"), ("remove", "Removed")):
        names = [_describe(i) for i in plan.preview if i.action == action]
        if names:
            parts.append(f"{verb} {', '.join(names)}.")
    if parts:
        return " ".join(parts)
    return "" if re.search(r"\b(customer|the user)\b", plan.text, re.I) else plan.text


def _peso(amount: int) -> str:
    return f"₱{amount / 100:,.2f}"


class LlmAgent:
    """Plans with Bedrock tool use, applies through the real cart and order services."""

    def __init__(
        self, catalog: Catalog, carts: CartService, orders: OrderService, model_id: str
    ) -> None:
        self._catalog = catalog
        self._carts = carts
        self._orders = orders
        self._model_id = model_id
        self._client: Any = None

    # preview and apply are two requests; the plan made at preview is reused on confirm
    _cache: ClassVar[dict[str, tuple[_Plan, int, float]]] = {}
    _lock = threading.Lock()

    def _bedrock(self) -> Any:
        if self._client is None:
            self._client = boto3.client("bedrock-runtime")
        return self._client

    def _lines(self, session_id: str) -> list[_Line]:
        cart = self._carts.get(session_id)
        out = []
        for line in cart.lines:
            item = self._catalog.get_item(line.item_id)
            known = {
                o.id: o.name
                for gid in (item.option_group_ids if item else [])
                for o in self._catalog.menu.option_groups[gid].options
            }
            out.append(
                _Line(
                    line.line_id,
                    line.item_id,
                    item.name if item else line.item_id,
                    line.quantity,
                    list(line.option_ids),
                    [known.get(o, o) for o in line.option_ids],
                    line.notes,
                )
            )
        return out

    def _think(self, session_id: str, message: str) -> _Plan:
        from kiosk.domain.agent.service import PreviewItem  # noqa: PLC0415 - circular import

        run = _ToolRun(self._catalog, self._lines(session_id), PreviewItem)
        cart_text = (
            "The cart is empty."
            if not run.sim
            else f"Current cart: {json.dumps(run.cart_for_model(detail=True))}"
        )
        messages: list[dict[str, Any]] = [
            {"role": "user", "content": [{"text": f'{cart_text}\n\nCustomer said: "{message}"'}]}
        ]
        text = ""
        for _ in range(MAX_TURNS):
            response = self._bedrock().converse(
                modelId=self._model_id,
                system=[{"text": SYSTEM}],
                messages=messages,
                toolConfig=TOOLS,
                inferenceConfig={"maxTokens": 700, "temperature": 0},
            )
            content = response["output"]["message"]["content"]
            messages.append({"role": "assistant", "content": content})
            text = " ".join(b.get("text", "") for b in content).strip() or text
            uses = [b["toolUse"] for b in content if "toolUse" in b]
            if response.get("stopReason") != "tool_use" or not uses:
                break
            results = []
            for use in uses:
                try:
                    output = run.run(use["name"], use.get("input") or {})
                    results.append(
                        {
                            "toolResult": {
                                "toolUseId": use["toolUseId"],
                                "content": [{"json": output}],
                            }
                        }
                    )
                except (ValueError, DomainError) as error:
                    results.append(
                        {
                            "toolResult": {
                                "toolUseId": use["toolUseId"],
                                "status": "error",
                                "content": [{"text": str(error)}],
                            }
                        }
                    )
            messages.append({"role": "user", "content": results})
        run.plan.text = re.sub(
            r"\s+", " ", re.sub(r"<thinking>.*?</thinking>", "", text, flags=re.S | re.I)
        ).strip()
        return run.plan

    def _apply(self, session_id: str, plan: _Plan) -> list[str]:
        real: dict[str, str] = {}
        mutations: list[str] = []
        names = {line.ref: line.name for line in self._lines(session_id)}
        for op in plan.ops:
            if op["t"] == "add":
                before = {line.line_id for line in self._carts.get(session_id).lines}
                cart = self._carts.add_line(
                    session_id, op["item_id"], op["quantity"], op["option_ids"], op["notes"]
                )
                match = [
                    line
                    for line in cart.lines
                    if line.item_id == op["item_id"]
                    and sorted(line.option_ids) == sorted(op["option_ids"])
                    and line.notes == op["notes"]
                ]
                if match:
                    real[op["ref"]] = match[0].line_id
                item = self._catalog.get_item(op["item_id"])
                names[real.get(op["ref"], op["ref"])] = item.name if item else op["item_id"]
                mutations.append(f"added {op['quantity']} x {item.name if item else op['item_id']}")
                del before
            elif op["t"] == "update":
                line_id = real.get(op["ref"], op["ref"])
                current = self._carts.get(session_id).find_line(line_id)
                self._carts.update_line(
                    session_id,
                    line_id,
                    op.get("quantity"),
                    op.get("option_ids"),
                    op["notes"] if "notes" in op else (current.notes if current else None),
                )
                mutations.append("changed an item")
            else:
                line_id = real.get(op["ref"], op["ref"])
                self._carts.remove_line(session_id, line_id)
                mutations.append(f"removed {names.get(line_id, 'an item')}")
        return mutations

    def _plan_for(self, session_id: str, message: str, version: int) -> _Plan:
        """The plan for this message: reused from the preview request when the cart is unchanged."""
        key = f"{session_id}|{message.strip().lower()}"
        with self._lock:
            hit = self._cache.get(key)
        if hit and hit[1] == version and time.time() - hit[2] < PLAN_TTL_SECONDS:
            return hit[0]
        plan = self._think(session_id, message)
        with self._lock:
            self._cache[key] = (plan, version, time.time())
        return plan

    def _checkout(
        self, session_id: str, plan: _Plan, mutations: list[str], *, confirm: bool
    ) -> AgentOutcome:
        from kiosk.adapters.ids import new_id  # noqa: PLC0415 - circular import
        from kiosk.domain.agent.service import AgentOutcome  # noqa: PLC0415 - circular import

        current = self._carts.get(session_id)
        total = self._carts.price(current).total
        if not current.lines:
            return AgentOutcome(message="Your cart is empty. Tell me what you'd like to order.")
        if not confirm or plan.checkout is None:
            return AgentOutcome(
                message=f'Ready to place the order for {_peso(total)}? Reply "confirm" to place.',
                mutations=mutations,
                needs_confirmation=True,
            )
        command = CreateOrder(
            session_id=session_id,
            order_type=plan.checkout,
            source=OrderSource.AGENT,
            idempotency_key=f"agent-{session_id}-{current.version}",
            correlation_id=new_id("req"),
        )
        order = self._orders.create_from_cart(command)
        token, _ = self._orders.issue_token(order)
        return AgentOutcome(
            message=(
                f"Order #{order.order_number_display} is placed for {_peso(total)}. "
                "Show this number at the counter and pay there."
            ),
            mutations=[*mutations, "checkout"],
            order=order,
            order_token=token,
        )

    def handle(
        self,
        *,
        session_id: str,
        message: str,
        confirm: bool,
        preview: bool,
        order_id: str | None,
        agent: AgentService,
    ) -> AgentOutcome:
        from kiosk.domain.agent.service import AgentOutcome  # noqa: PLC0415 - circular import

        plan = self._plan_for(session_id, message, self._carts.get(session_id).version)
        if preview:
            text = "Ready to place the order?" if plan.checkout else _summarize(plan)
            return AgentOutcome(
                message=text or "I didn't catch that.",
                preview=plan.preview,
                clarification=plan.clarification,
                needs_confirmation=plan.checkout is not None,
            )
        with self._lock:
            self._cache.pop(f"{session_id}|{message.strip().lower()}", None)
        mutations = self._apply(session_id, plan)
        if plan.checkout is not None:
            return self._checkout(session_id, plan, mutations, confirm=confirm)
        total = self._carts.price(self._carts.get(session_id)).total
        totals = f"Total: {_peso(total)}." if mutations else ""
        text = " ".join(p for p in (_summarize(plan), totals) if p)
        return AgentOutcome(
            message=text or "Your cart is unchanged.",
            mutations=mutations,
            clarification=plan.clarification,
        )
