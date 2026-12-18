import { drizzle } from "drizzle-orm/node-postgres";
import { migrate as drizzleMigrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { fileURLToPath } from "url";

export function createDb(url: string) {
  const pool = new Pool({ connectionString: url });
  const db = drizzle(pool);
  return { db, pool };
}

export async function migrate(db: ReturnType<typeof drizzle>) {
  const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
  await drizzleMigrate(db, { migrationsFolder });
}
