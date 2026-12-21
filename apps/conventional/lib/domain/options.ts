import type { MenuItem, Option, OptionGroup } from "@kiosk/contracts";

import { ValidationError } from "./errors";

function groupsFor(item: MenuItem, groups: Record<string, OptionGroup>): OptionGroup[] {
  return item.optionGroupIds.map((id) => {
    const group = groups[id];
    if (!group) throw new ValidationError("Menu option group is missing", { groupId: id });
    return group;
  });
}

function selected(group: OptionGroup, requested: Set<string>): Option[] {
  return group.options.filter((option) => requested.has(option.id));
}

function withDefault(group: OptionGroup, chosen: Option[]): Option[] {
  if (chosen.length > 0 || !group.required) return chosen;
  if (!group.defaultOptionId) {
    throw new ValidationError("Required option group has no selection", { groupId: group.id });
  }
  const fallback = group.options.find((option) => option.id === group.defaultOptionId);
  if (!fallback) throw new ValidationError("Default option is not in its group");
  return [fallback];
}

export function resolveOptions(
  item: MenuItem,
  groups: Record<string, OptionGroup>,
  requestedIds: string[],
): Option[] {
  const requested = new Set(requestedIds);
  const itemGroups = groupsFor(item, groups);
  const known = new Set(itemGroups.flatMap((group) => group.options.map((option) => option.id)));
  const unknown = [...requested].filter((id) => !known.has(id));
  if (unknown.length > 0) {
    throw new ValidationError("Unknown option for this item", { optionIds: unknown });
  }
  const resolved: Option[] = [];
  for (const group of itemGroups) {
    const chosen = withDefault(group, selected(group, requested));
    if (chosen.length < group.minSelect || chosen.length > group.maxSelect) {
      throw new ValidationError("Wrong number of options", { groupId: group.id });
    }
    resolved.push(...chosen);
  }
  return resolved;
}
