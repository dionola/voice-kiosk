import { describe, expect, it } from "vitest";

import { isWithinSchedule } from "@/lib/domain/schedule";

const FRIDAY_11 = new Date("2026-12-04T03:00:00Z");
const FRIDAY_2330 = new Date("2026-12-04T15:30:00Z");
const SATURDAY_0130 = new Date("2026-12-04T17:30:00Z");

describe("availability schedules", () => {
  it("treats empty days as always available", () => {
    expect(isWithinSchedule(null)).toBe(true);
    expect(isWithinSchedule({ days: [], startMinute: 0, endMinute: 0 })).toBe(true);
  });

  it("checks Manila day and minute windows", () => {
    const friday = 5;
    expect(
      isWithinSchedule({ days: [friday], startMinute: 600, endMinute: 720 }, FRIDAY_11),
    ).toBe(true);
    expect(
      isWithinSchedule({ days: [friday], startMinute: 0, endMinute: 600 }, FRIDAY_11),
    ).toBe(false);
    expect(
      isWithinSchedule({ days: [6], startMinute: 600, endMinute: 720 }, FRIDAY_11),
    ).toBe(false);
  });

  it("supports overnight windows using the previous day", () => {
    const friday = 5;
    const window = { days: [friday], startMinute: 1380, endMinute: 120 };
    expect(isWithinSchedule(window, FRIDAY_2330)).toBe(true);
    expect(isWithinSchedule(window, SATURDAY_0130)).toBe(true);
    expect(isWithinSchedule(window, FRIDAY_11)).toBe(false);
  });
});
