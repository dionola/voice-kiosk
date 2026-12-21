"""Pure menu catalog behaviour."""

from kiosk.domain.menu.catalog import (
    Catalog,
    build_aliases,
    infer_discount_eligible,
    infer_station,
    normalize,
)


def test_normalize_removes_punctuation_and_accents() -> None:
    assert normalize("1-pc. Chickenjoy") == "1 pc chickenjoy"
    assert normalize("  Jolly   Spaghetti  ") == "jolly spaghetti"
    assert normalize("Piña") == "pina"


def test_station_routing() -> None:
    assert infer_station("1-pc. Chickenjoy", "Chickenjoy") == "fry"
    assert infer_station("Jolly Spaghetti", "Jolly Spaghetti") == "pasta"
    assert infer_station("Pineapple Juice", "Drinks") == "drinks"
    assert infer_station("Yumburger", "Burgers") == "grill"
    assert infer_station("Peach Mango Pie", "Desserts") == "dessert"
    assert infer_station("Extra Rice", "Sides") == "counter"


def test_discount_eligibility() -> None:
    assert infer_discount_eligible("1-pc. Chickenjoy", "Chickenjoy") is True
    assert infer_discount_eligible("Kiddie Meal", "Kids") is False
    assert infer_discount_eligible("San Miguel Beer", "Drinks") is False


def test_aliases() -> None:
    aliases = build_aliases("Jolly Spaghetti")
    assert "spag" in aliases
    assert "jolly spaghetti" in aliases
    assert "chickenjoy" in build_aliases("1-pc. Chickenjoy")


def test_catalog_lookup_and_search(catalog: Catalog) -> None:
    assert catalog.get_item("jolly-spaghetti") is not None
    assert catalog.get_item("missing") is None
    assert len(list(catalog.iter_items())) == 105
    assert catalog.search("spag")[0].id == "jolly-spaghetti"
    assert catalog.search("") == []
    assert len(catalog.search("chickenjoy", limit=2)) == 2


def test_catalog_from_menu_round_trip(catalog: Catalog) -> None:
    rebuilt = Catalog.from_menu(catalog.menu)
    assert rebuilt.menu.version == catalog.menu.version
    assert len(rebuilt.items_by_id) == len(catalog.items_by_id)
