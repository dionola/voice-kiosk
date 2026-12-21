import { createEventSourceRealtime } from "@kiosk/realtime";

export const realtime = createEventSourceRealtime("/api/events");
