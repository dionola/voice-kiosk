import { sql } from "drizzle-orm";
import postgres from "postgres";

import { db, connectionString } from "../db";

export interface RealtimeEvent {
  type: string;
  orderId: string;
  branchId: string;
  status: string;
  paymentStatus: string;
  version: number;
}

export async function publishOrderEvent(event: RealtimeEvent): Promise<void> {
  await db.execute(sql`select pg_notify('kiosk_events', ${JSON.stringify(event)})`);
}

export async function subscribeOrderEvents(
  onEvent: (event: RealtimeEvent) => void,
): Promise<() => Promise<void>> {
  const client = postgres(connectionString, { max: 1 });
  const { unlisten } = await client.listen("kiosk_events", (payload) => {
    onEvent(JSON.parse(payload) as RealtimeEvent);
  });
  return async () => {
    await unlisten();
    await client.end();
  };
}
