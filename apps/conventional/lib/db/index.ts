import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema";

export const connectionString =
  process.env.DATABASE_URL ?? "postgres://localhost:5432/kiosk";

const globalForDb = globalThis as unknown as {
  kioskSql?: ReturnType<typeof postgres>;
};

const client = globalForDb.kioskSql ?? postgres(connectionString, { max: 10 });

if (process.env.NODE_ENV !== "production") globalForDb.kioskSql = client;

export const db = drizzle(client, { schema });
