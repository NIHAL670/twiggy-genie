import { drizzle as nodeDB } from "drizzle-orm/node-postgres";
import { drizzle as embeddedDB } from "drizzle-orm/pglite";
import { migrate as migrateNode } from "drizzle-orm/node-postgres/migrator";
import { migrate as migrateLite } from "drizzle-orm/pglite/migrator";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { sql, type SQL } from "drizzle-orm";
import { mkdirSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
export { sql };
export type Run = <T = Record<string, unknown>>(s: SQL) => Promise<T[]>;
type Connection = { execute: (s: SQL) => Promise<{ rows: unknown[] }> };
function runner(c: Connection): Run {
  return async <T>(statement: SQL) => (await c.execute(statement)).rows as T[];
}
export async function open(
  url = process.env.DATABASE_URL,
  path = process.env.DATA_DIR || ".local/postgres",
) {
  const options = { migrationsFolder: "db" };
  if (url) {
    const pool = new pg.Pool({ connectionString: url, max: 12 });
    pool.on("error", () => console.error("Idle database connection lost"));
    const db = nodeDB(pool);
    return {
      run: runner(db),
      tx: <T>(f: (r: Run) => Promise<T>) => db.transaction((t) => f(runner(t))),
      migrate: () => migrateNode(db, options),
      close: () => pool.end(),
    };
  }
  if (path !== "memory://") mkdirSync(path, { recursive: true });
  const lite = new PGlite(path),
    db = embeddedDB(lite);
  return {
    run: runner(db),
    tx: <T>(f: (r: Run) => Promise<T>) => db.transaction((t) => f(runner(t))),
    migrate: () => migrateLite(db, options),
    close: () => lite.close(),
  };
}
export type Store = Awaited<ReturnType<typeof open>>;
export const token = () => randomBytes(32).toString("base64url");
export const digest = (s: string) =>
  createHash("sha256").update(s).digest("hex");
export class Fault extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 409,
  ) {
    super(message);
  }
}
export function requireThat(
  value: unknown,
  code: string,
  message: string,
  status = 409,
): asserts value {
  if (!value) throw new Fault(code, message, status);
}
