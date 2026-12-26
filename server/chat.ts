import type { Express } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { converse, type State, type Reply } from "../agent/genie";
import { identity } from "./auth";
import { sql, type Store, requireThat as ensure } from "./database";
import { mode } from "../agent/model";
export function chatRoutes(app: Express, db: Store, mcp?: string) {
  app.post("/api/chat", async (req, res) => {
    const user = identity(res);
    const turn = z
      .strictObject({
        id: z.uuid().default(() => randomUUID()),
        text: z.string().trim().min(1).max(600),
        step: z.uuid().optional(),
      })
      .parse(req.body);
    const [cached] = await db.run<{ reply: Reply }>(
      sql`SELECT reply FROM turns WHERE owner=${user.id} AND id=${turn.id}`,
    );
    const lease = randomUUID();
    const [row] = cached
      ? []
      : await db.run<{ state: State }>(
          sql`UPDATE conversations SET busy_until=${Date.now() + 100000},lease=${lease} WHERE owner=${user.id} AND busy_until<${Date.now()} RETURNING state`,
        );
    ensure(row || cached, "BUSY", "Please wait for the current turn.");
    res.set({
      "Content-Type": "application/x-ndjson",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();
    const emit = (e: unknown) => {
      if (!res.destroyed) res.write(JSON.stringify(e) + "\n");
    };
    try {
      const result =
        cached?.reply ??
        (await converse({
          turn,
          state: row.state,
          profile: user.profile,
          bearer: user.bearer,
          endpoint: mcp || "http://127.0.0.1:" + req.socket.localPort + "/mcp",
          emit,
        }));
      if (!cached)
        await db.tx(async (run) => {
          const saved = await run(
            sql`UPDATE conversations SET state=${JSON.stringify(row.state)}::jsonb,lease=NULL,busy_until=0 WHERE owner=${user.id} AND lease=${lease} RETURNING owner`,
          );
          ensure(saved.length, "STALE_TURN", "Please refresh.");
          await run(
            sql`INSERT INTO turns VALUES(${user.id},${turn.id},${JSON.stringify(result)}::jsonb) ON CONFLICT DO NOTHING`,
          );
        });
      for (const chunk of result.text.match(/.{1,25}(?:\s|$)|\S+/g) ?? []) {
        emit({ type: "delta", text: chunk });
        await new Promise((r) => setTimeout(r, 12));
      }
      emit({ type: "done", result });
    } catch (e) {
      console.error("Chat unavailable", e instanceof Error ? e.name : "error");
      await db.run(
        sql`UPDATE conversations SET busy_until=0,lease=NULL WHERE owner=${user.id} AND lease=${lease}`,
      );
      emit({
        type: "done",
        result: {
          kind: "error",
          mode: mode(),
          trace: [],
          text: "Connection interrupted. Check your cart and order history before retrying.",
        },
      });
    } finally {
      res.end();
    }
  });
}
