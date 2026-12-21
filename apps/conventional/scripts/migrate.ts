import { migrate } from "drizzle-orm/postgres-js/migrator";

import { db } from "../lib/db";

async function main() {
  await migrate(db, { migrationsFolder: "./drizzle" });
  console.log("migrations applied");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
