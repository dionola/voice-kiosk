"""Option validation and defaults."""

import pytest

from kiosk.domain.errors import ValidationError
from kiosk.domain.menu.catalog import Catalog
from kiosk.domain.menu.models import MenuItem
from kiosk.domain.menu.options import resolve_options


def test_required_group_applies_default(catalog: Catalog) -> None:
    item = catalog.get_item("1-pc-chickenjoy")
    assert item is not None
    options = resolve_options(item, catalog.menu.option_groups, [])
    assert [option.id for option in options] == ["regular-chickenjoy"]


def test_requested_options_keep_group_order(catalog: Catalog) -> None:
    item = catalog.get_item("1-pc-chickenjoy")
    assert item is not None
    options = resolve_options(
        item,
        catalog.menu.option_groups,
        ["regular-fries", "spicy-chickenjoy"],
    )
    assert [option.id for option in options] == ["spicy-chickenjoy", "regular-fries"]


def test_unknown_option_is_rejected(catalog: Catalog) -> None:
    item = catalog.get_item("coke-regular")
    assert item is not None
    with pytest.raises(ValidationError):
        resolve_options(item, catalog.menu.option_groups, ["pineapple-juice"])


def test_required_group_without_default_is_rejected(catalog: Catalog) -> None:
    item = catalog.get_item("1-pc-chickenjoy-with-double-rice-and-regular-iced-tea")
    assert item is not None
    with pytest.raises(ValidationError):
        resolve_options(item, catalog.menu.option_groups, [])


def test_too_many_options_is_rejected(catalog: Catalog) -> None:
    item = catalog.get_item("1-pc-chickenjoy")
    assert item is not None
    with pytest.raises(ValidationError):
        resolve_options(
            item,
            catalog.menu.option_groups,
            ["coke-regular", "sprite-regular"],
        )


def test_missing_option_group_is_rejected(catalog: Catalog) -> None:
    broken = MenuItem(
        id="broken",
        category_id="chickenjoy",
        name="Broken",
        price=100,
        option_group_ids=["does-not-exist"],
    )
    with pytest.raises(ValidationError):
        resolve_options(broken, catalog.menu.option_groups, [])
