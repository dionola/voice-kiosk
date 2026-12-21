"""Create the local table and load the recovered menu snapshot."""

from kiosk.adapters.dynamodb.menu_repository import MenuRepository
from kiosk.adapters.dynamodb.table import create_table_if_missing, get_table
from kiosk.config import get_settings
from kiosk.domain.menu.catalog import Catalog


def main() -> None:
    """Seed the configured branch. Safe to run repeatedly."""
    settings = get_settings()
    if not settings.is_local:
        raise SystemExit("seed_local only runs with APP_ENV=local or test")
    create_table_if_missing(
        settings.kiosk_table_name,
        endpoint_url=settings.dynamodb_endpoint_url,
        region_name=settings.aws_region,
    )
    catalog = Catalog.from_file(settings.menu_data_path)
    repository = MenuRepository(get_table(), settings.branch_id)
    repository.delete_menu()
    count = repository.put_menu(catalog)
    print(
        f"seeded branch={settings.branch_id} table={settings.kiosk_table_name} "
        f"items={count} categories={len(catalog.menu.categories)} "
        f"option_groups={len(catalog.menu.option_groups)}"
    )


if __name__ == "__main__":
    main()
