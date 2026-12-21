"""Option-group validation and defaults. One rule set for UI, cart and agent."""

from __future__ import annotations

from kiosk.domain.errors import ValidationError
from kiosk.domain.menu.models import MenuItem, Option, OptionGroup


def _groups_for(item: MenuItem, groups: dict[str, OptionGroup]) -> list[OptionGroup]:
    resolved: list[OptionGroup] = []
    for group_id in item.option_group_ids:
        group = groups.get(group_id)
        if group is None:
            raise ValidationError("Menu option group is missing", groupId=group_id)
        resolved.append(group)
    return resolved


def _validate_known(item_groups: list[OptionGroup], requested: set[str]) -> None:
    known = {option.id for group in item_groups for option in group.options}
    unknown = requested - known
    if unknown:
        raise ValidationError("Unknown option for this item", optionIds=sorted(unknown))


def _selected(group: OptionGroup, requested: set[str]) -> list[Option]:
    return [option for option in group.options if option.id in requested]


def _with_default(group: OptionGroup, selected: list[Option]) -> list[Option]:
    if selected or not group.required:
        return selected
    if group.default_option_id is None:
        raise ValidationError("Required option group has no selection", groupId=group.id)
    default = next(
        (option for option in group.options if option.id == group.default_option_id), None
    )
    if default is None:
        raise ValidationError("Default option is not in its group", groupId=group.id)
    return [default]


def _check_count(group: OptionGroup, selected: list[Option]) -> None:
    if len(selected) < group.min_select or len(selected) > group.max_select:
        raise ValidationError(
            "Wrong number of options",
            groupId=group.id,
            minSelect=group.min_select,
            maxSelect=group.max_select,
        )


def resolve_options(
    item: MenuItem,
    groups: dict[str, OptionGroup],
    requested_option_ids: list[str],
) -> list[Option]:
    """Validate requested options, apply required defaults, keep group order."""
    requested = set(requested_option_ids)
    item_groups = _groups_for(item, groups)
    _validate_known(item_groups, requested)
    resolved: list[Option] = []
    for group in item_groups:
        selected = _selected(group, requested)
        selected = _with_default(group, selected)
        _check_count(group, selected)
        resolved.extend(selected)
    return resolved
