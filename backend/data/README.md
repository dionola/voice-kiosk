# Menu data provenance

`menu.json` and `menu.source.json` were recovered from the unmerged
`origin/claude/funny-fermi-lmg5xj` branch (not from `main`).

- `menu.source.json`: the scraped source (categories, items, option templates).
- `menu.json`: the normalised output committed by that branch:
  - 11 categories, 105 items, 5 option groups
  - prices in **centavos**
  - menu version `1.0+2026-01-28`

The prices are **demo prices from a January 2026 scrape**, not a live price list. They are editable in
Admin in phase 3. The images are hotlinked from `jollibee-menu.com`; phase 2 copies them into the app/S3
so the demo does not depend on a third-party host.

The Jollibee branding is kept at the owner's request. See `docs/audit-v1.md` risk R1 for the trademark
note.
