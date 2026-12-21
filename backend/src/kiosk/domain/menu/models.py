"""Menu models mirrored from the recovered v1 dataset.

Prices are integer centavos. The source JSON is the normalised output of the
unmerged `claude/funny-fermi-lmg5xj` branch; see backend/data/README.md.
"""

from pydantic import Field

from kiosk.domain.base import CamelModel


class Option(CamelModel):
    id: str
    name: str
    price_delta: int = 0
    image: str | None = None


class OptionGroup(CamelModel):
    id: str
    name: str
    kind: str = "option"
    required: bool = False
    min_select: int = 0
    max_select: int = 1
    default_option_id: str | None = None
    options: list[Option] = Field(default_factory=list)


class AvailabilitySchedule(CamelModel):
    days: list[int] = Field(default_factory=list)
    start_minute: int = Field(default=0, ge=0, le=1439)
    end_minute: int = Field(default=0, ge=0, le=1439)


class Category(CamelModel):
    id: str
    name: str
    image: str | None = None
    sequence: int = 0


class MenuItem(CamelModel):
    id: str
    category_id: str
    name: str
    description: str | None = None
    price: int
    image: str | None = None
    available: bool = True
    archived: bool = False
    sequence: int = 0
    option_group_ids: list[str] = Field(default_factory=list)
    aliases: list[str] = Field(default_factory=list)
    station: str = "counter"
    discount_eligible: bool = True
    schedule: AvailabilitySchedule | None = None


class Menu(CamelModel):
    version: str
    currency: str = "PHP"
    categories: list[Category] = Field(default_factory=list)
    option_groups: dict[str, OptionGroup] = Field(default_factory=dict)
    items: list[MenuItem] = Field(default_factory=list)
