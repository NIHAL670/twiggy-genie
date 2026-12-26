import { open, sql } from "./database";
import { build } from "./app";
import { seed } from "../scripts/setup";
import { demoAccounts } from "./demo";
const db = await open();
await db.migrate();
const [count] = await db.run(sql`SELECT count(*)::int n FROM dishes`);
if (!count.n) await seed(db);
if (process.env.DEMO_ACCOUNTS !== "off") await demoAccounts(db);
const port = Number(
  process.env.PORT ||
    (process.argv.includes("--port")
      ? process.argv[process.argv.indexOf("--port") + 1]
      : 3100),
);
const { app, tick } = build(db, { step: Number(process.env.STEP_MS || 15000) });
await tick();
const server = app.listen(port, process.env.HOST || "127.0.0.1", () =>
  console.log("Twiggy listening on", port),
);
const timer = setInterval(
  () => tick().catch(() => console.error("Simulator tick failed")),
  1000,
);
const cleanup = setInterval(
  () =>
    db
      .run(
        sql`DELETE FROM users u WHERE temporary AND NOT EXISTS(SELECT 1 FROM sessions s WHERE s.owner=u.id AND expires>now())`,
      )
      .catch(() => console.error("Session cleanup failed")),
  3600000,
);
for (const event of ["SIGTERM", "SIGINT"])
  process.once(event, () => {
    clearInterval(timer);
    clearInterval(cleanup);
    server.close();
    server.closeAllConnections();
    void db.close();
  });
