"""Show or change the kiosk's monthly AI budget.

KIOSK_TABLE_NAME=<table> uv run python scripts/ai_budget.py          # what was spent
KIOSK_TABLE_NAME=<table> uv run python scripts/ai_budget.py 2.50     # new monthly limit in dollars
"""

import sys

from kiosk.adapters.clock import SystemClock
from kiosk.adapters.dynamodb.ai_budget import AiBudget
from kiosk.adapters.dynamodb.table import get_table
from kiosk.config import get_settings


def main() -> None:
    budget = AiBudget(get_table(), get_settings(), SystemClock())
    if len(sys.argv) > 1:
        budget.set_limit(float(sys.argv[1]))
    status = budget.status()
    state = "AI is on" if status.available else "AI is off until next month"
    print(f"{status.month}: ${status.spent_usd:.4f} of ${status.limit_usd:.2f} used. {state}.")
    for feature, cost in sorted(status.by_feature.items()):
        print(f"  {feature}: ${cost:.4f}")


if __name__ == "__main__":
    main()
