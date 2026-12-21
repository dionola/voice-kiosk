import { createEventSourceRealtime } from "@kiosk/realtime";

const BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";

export const realtime = createEventSourceRealtime(`${BASE}/v1/events`);
