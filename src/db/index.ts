import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { env, Logger } from "@api/utils";
import * as schema from "@api/db/schemas";

// eslint-disable-next-line import-x/no-mutable-exports -- reassigned once `initDb` connects
export let db: ReturnType<typeof drizzle<typeof schema>>;

export const initDb = async () => {
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
  });

  await pool
    .connect()
    .then((client) => {
      Logger.info("INIT", "Connected to database");
      client.release();
    })
    .catch((error: unknown) => {
      Logger.error("INIT", `Failed to connect to database ${String(error)}}`);
      throw new Error(`Failed to connect to database ${String(error)}`);
    });

  db = drizzle(pool, {
    schema,
  });

  await migrate(db, {
    migrationsFolder: "./src/db/migrations",
  })
    .then(() => {
      Logger.info("INIT", "Migrated database");
    })
    .catch((error: unknown) => {
      Logger.error("INIT", `Failed to migrate database ${String(error)}`);
      throw new Error(`Failed to migrate database ${String(error)}`);
    });
};
