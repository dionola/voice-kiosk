import type { AvailabilitySchedule } from "@kiosk/contracts";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function clock(now: Date, timeZone: string): { day: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const lookup = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const hour = Number(lookup.hour === "24" ? 0 : lookup.hour);
  return { day: DAYS.indexOf(lookup.weekday ?? ""), minute: hour * 60 + Number(lookup.minute) };
}

function simpleWindow(schedule: AvailabilitySchedule, day: number, minute: number): boolean {
  if (!schedule.days.includes(day)) return false;
  if (minute < schedule.startMinute) return false;
  return minute < schedule.endMinute;
}

function overnightWindow(schedule: AvailabilitySchedule, day: number, minute: number): boolean {
  if (schedule.days.includes(day) && minute >= schedule.startMinute) return true;
  if (!schedule.days.includes((day + 6) % 7)) return false;
  return minute < schedule.endMinute;
}

function withinWindow(schedule: AvailabilitySchedule, day: number, minute: number): boolean {
  if (schedule.startMinute <= schedule.endMinute) return simpleWindow(schedule, day, minute);
  return overnightWindow(schedule, day, minute);
}

export function isWithinSchedule(
  schedule: AvailabilitySchedule | null | undefined,
  now = new Date(),
  timeZone = "Asia/Manila",
): boolean {
  if (!schedule || schedule.days.length === 0) return true;
  const { day, minute } = clock(now, timeZone);
  return withinWindow(schedule, day, minute);
}
