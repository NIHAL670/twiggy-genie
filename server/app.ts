import express, {
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { ZodError } from "zod";
import { rateLimit } from "express-rate-limit";
import { installAuth, identity } from "./auth";
import { Fault, sql, digest, type Store } from "./database";
import { tools, type Name } from "./contract";
import { commerce } from "./commerce";
import { serveMCP } from "./mcp";
import { chatRoutes } from "./chat";
export function build(
  db: Store,
  options: { clock?: () => number; step?: number; mcp?: string } = {},
) {
  const app = express();
  if (process.env.TRUST_PROXY_HOPS)
    app.set("trust proxy", Number(process.env.TRUST_PROXY_HOPS));
  const { tick, execute } = commerce(db, options.clock, options.step);
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    res.set("X-Content-Type-Options", "nosniff");
    res.set(
      "Content-Security-Policy",
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'",
    );
    const origins = (
      process.env.PUBLIC_ORIGIN ||
      process.env.RENDER_EXTERNAL_URL ||
      ""
    )
      .split(",")
      .filter(Boolean);
    const host = req.headers.host || "";
    const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
    const origin = req.get("origin");
    // Browsers mark inbound links as cross-site, including links from chat.
    // Only the public page and readiness response can be opened this way.
    const publicRead =
      (req.method === "GET" || req.method === "HEAD") &&
      ["/", "/index.html", "/health"].includes(req.path);
    const foreignOrigin =
      origin &&
      !origins.includes(origin) &&
      !(local && origin === "http://" + host);
    if (
      (!local && !origins.some((o) => new URL(o).host === host)) ||
      (!publicRead &&
        (foreignOrigin || req.get("sec-fetch-site") === "cross-site"))
    ) {
      res.status(403).json({ code: "ORIGIN_DENIED" });
      return;
    }
    if (req.path.startsWith("/api") || req.path === "/mcp")
      res.set("Cache-Control", "no-store");
    next();
  });
  app.use(express.json({ limit: "64kb" }));
  app.get("/health", async (req, res) => {
    // Let deployment checks distinguish a healthy old instance during a rollout.
    const commit = process.env.RENDER_GIT_COMMIT;
    if (commit && /^[a-f0-9]{40}$/.test(commit))
      res.set("X-Twiggy-Commit", commit);
    res.set("Cache-Control", "no-store");
    const [row] = await db.run(sql`SELECT count(*)::int dishes FROM dishes`);
    res.status(row.dishes === 3000 ? 200 : 503).json(row);
  });
  installAuth(app, db);
  app.post("/mcp", (req, res) => serveMCP(req, res, identity(res).id, execute));
  app.all("/mcp", (req, res) => {
    res.setHeader("Allow", "POST");
    res.sendStatus(405);
  });
  const routes: Record<Name, string> = {
    search_restaurants: "restaurants/search",
    get_menu: "menu",
    add_to_cart: "cart/items",
    view_cart: "cart",
    preview_order: "orders/preview",
    place_order: "orders/place",
    track_order: "orders/track",
    cancel_order: "orders/cancel",
  };
  for (const name of Object.keys(tools) as Name[]) {
    app.post("/api/" + routes[name], async (req, res) => {
      res.json(await execute(identity(res).id, name, req.body ?? {}));
    });
  }
  app.get("/api/cart", async (req, res) => {
    res.json(await execute(identity(res).id, "view_cart", {}));
  });
  app.get("/api/restaurants/:id/menu", async (req, res) => {
    res.json(
      await execute(identity(res).id, "get_menu", {
        restaurant_id: req.params.id,
      }),
    );
  });
  app.get("/api/orders", async (req, res) => {
    const orders = await db.run(
      sql`SELECT id order_id,status,placed,receipt FROM orders WHERE owner=${identity(res).id} ORDER BY placed DESC LIMIT 20`,
    );
    res.json({ orders });
  });
  app.get("/api/events", async (req, res) => {
    const user = identity(res);
    res.set({ "Content-Type": "text/event-stream", "X-Accel-Buffering": "no" });
    res.flushHeaders();
    let seq = Number(req.get("last-event-id") || 0),
      active = false;
    if (!Number.isSafeInteger(seq) || seq < 0) seq = 0;
    const send = async () => {
      if (active || res.destroyed) return;
      active = true;
      try {
        const live = await db.run(
          sql`SELECT 1 FROM sessions WHERE token_hash=${digest(user.bearer)} AND expires>now()`,
        );
        if (!live.length) {
          clearInterval(timer);
          res.end();
          return;
        }
        const rows = await db.run<{ seq: string }>(
          sql`SELECT e.seq,e.order_id,e.status,e.at_ms FROM order_events e JOIN orders o ON o.id=e.order_id WHERE o.owner=${user.id} AND seq>${seq} ORDER BY seq LIMIT 100`,
        );
        for (const row of rows) {
          seq = Number(row.seq);
          res.write(`id: ${seq}\ndata: ${JSON.stringify(row)}\n\n`);
        }
        if (!rows.length) res.write(": ping\n\n");
      } catch {
        clearInterval(timer);
        res.end();
      } finally {
        active = false;
      }
    };
    const timer = setInterval(send, 1500);
    res.on("close", () => clearInterval(timer));
    await send();
  });
  app.use("/api/chat", rateLimit({ limit: 180, windowMs: 60000 }));
  chatRoutes(app, db, options.mcp);
  app.use(express.static("dist"));
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err instanceof Fault) {
      res.status(err.status).json({ code: err.code, message: err.message });
      return;
    }
    if (err instanceof ZodError || err instanceof SyntaxError) {
      res.status(400).json({
        code: "INVALID_INPUT",
        message:
          err instanceof ZodError ? err.issues[0].message : "Invalid JSON.",
      });
      return;
    }
    console.error(
      "Request failed",
      err instanceof Error ? err.name : "Unknown",
    );
    res.status(500).json({ code: "SERVER_ERROR", message: "Please retry." });
  });
  return { app, tick };
}
