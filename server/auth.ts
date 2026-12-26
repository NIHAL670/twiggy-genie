import { randomUUID } from "node:crypto";
import { hash, verify, Algorithm } from "@node-rs/argon2";
import { z } from "zod";
import { parseCookie, stringifySetCookie } from "cookie";
import type { Express, Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import {
  sql,
  token,
  digest,
  requireThat as ensure,
  type Store,
} from "./database";
import { profile, type Profile } from "./contract";
import { normalize } from "./policy";
import { revoke } from "./commerce";
export type Identity = {
  id: string;
  profile: Profile;
  bearer: string;
  email: string | null;
};
export const identity = (res: Response) => res.locals.user as Identity;
function validated(raw: unknown) {
  const data = profile.parse(raw);
  ensure(
    (data.lat == null) === (data.lng == null),
    "LOCATION",
    "Supply both latitude and longitude.",
    400,
  );
  return { ...data, allergens: normalize(data.allergens) };
}
const credentials = z.strictObject({
  email: z
    .email()
    .max(190)
    .transform((x) => x.toLowerCase()),
  password: z.string().min(10).max(128),
});
const cookie = (value: string, age: number) =>
  stringifySetCookie({
    name: "twiggy",
    value,
    path: "/",
    httpOnly: true,
    maxAge: age,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
  });
export const hashPassword = (password: string) =>
  hash(password, {
    algorithm: Algorithm.Argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
export function installAuth(app: Express, db: Store) {
  const limiter = rateLimit({ limit: 30, windowMs: 60000 }),
    evalLimit = rateLimit({ limit: 240, windowMs: 60000 });
  async function issue(
    req: Request,
    res: Response,
    mode: "login" | "signup" | "eval" | "guest",
  ) {
    const simple = mode === "eval" || mode === "guest";
    const auth = simple
      ? null
      : credentials.parse({
          email: req.body?.email,
          password: req.body?.password,
        });
    let uid = randomUUID() as string;
    const secret = token(),
      age = simple ? 14400 : 86400;
    const p =
      mode === "login"
        ? null
        : validated(mode === "signup" ? req.body.profile : req.body);
    const pw = mode === "signup" ? await hashPassword(auth!.password) : null;
    if (mode === "login") {
      const [found] = await db.run<{ id: string; password_hash: string }>(
        sql`SELECT id,password_hash FROM users WHERE email=${auth!.email}`,
      );
      ensure(
        found && (await verify(found.password_hash, auth!.password)),
        "LOGIN_FAILED",
        "Check your email and password.",
        401,
      );
      uid = found.id;
    }
    await db.tx(async (run) => {
      if (mode !== "login") {
        const added = await run(
          sql`INSERT INTO users(id,email,password_hash,profile,temporary) VALUES(${uid},${auth?.email ?? null},${pw},${JSON.stringify(p)}::jsonb,${simple}) ON CONFLICT DO NOTHING RETURNING id`,
        );
        ensure(
          added.length,
          "EMAIL_TAKEN",
          "An account already uses this email.",
        );
        await run(sql`INSERT INTO carts(owner) VALUES(${uid})`);
        await run(sql`INSERT INTO conversations(owner) VALUES(${uid})`);
      }
      await run(
        sql`INSERT INTO sessions VALUES(${digest(secret)},${uid},now()+${age} * interval '1 second')`,
      );
    });
    if (mode === "eval") {
      res.json({ token: secret });
      return;
    }
    res.setHeader("Set-Cookie", cookie(secret, age));
    res.json({ ok: true });
  }
  app.post("/api/eval/token", evalLimit, (req, res) => issue(req, res, "eval"));
  for (const mode of ["signup", "login", "guest"] as const)
    app.post("/api/" + mode, limiter, (req, res) => issue(req, res, mode));
  app.use(["/api", "/mcp"], async (req, res, next) => {
    const header = req.get("authorization");
    const bearer =
      header?.match(/^Bearer ([A-Za-z0-9_-]{43})$/i)?.[1] ??
      (req.baseUrl === "/api" && !header
        ? parseCookie(req.headers.cookie || "").twiggy
        : undefined);
    const [user] = bearer
      ? await db.run<Identity>(
          sql`SELECT u.id,u.profile,u.email FROM sessions s JOIN users u ON s.owner=u.id WHERE token_hash=${digest(bearer)} AND expires>now()`,
        )
      : [];
    if (!user) {
      res.setHeader("WWW-Authenticate", 'Bearer realm="twiggy"');
      res
        .status(401)
        .json({ code: "UNAUTHENTICATED", message: "Please sign in." });
      return;
    }
    res.locals.user = { ...user, bearer };
    next();
  });
  app.post("/api/token", limiter, async (req, res) => {
    const user = identity(res);
    ensure(
      user.email && !req.get("authorization"),
      "LOGIN_REQUIRED",
      "Log in through the web app to issue an assistant token.",
      403,
    );
    const secret = token();
    await db.run(
      sql`INSERT INTO sessions VALUES(${digest(secret)},${user.id},now()+interval '1 hour')`,
    );
    res.json({ token: secret, expires_in: 3600 });
  });
  app.post("/api/logout", async (req, res) => {
    await db.run(
      sql`DELETE FROM sessions WHERE token_hash=${digest(identity(res).bearer)}`,
    );
    res.setHeader("Set-Cookie", cookie("", 0));
    res.json({ ok: true });
  });
  app.get("/api/profile", (req, res) => {
    const { id, email, profile } = identity(res);
    // Lets the web app tie a tab's saved chat to its owner without the raw ID.
    res.json({ email, profile, chat_key: digest("chat:" + id).slice(0, 24) });
  });
  app.put("/api/profile", async (req, res) => {
    const user = identity(res),
      p = validated(req.body);
    ensure(
      !user.email || !req.get("authorization"),
      "PROFILE_LOCKED",
      "Use the signed-in web app to edit your profile.",
      403,
    );
    await db.tx(async (run) => {
      await run(
        sql`UPDATE users SET profile=${JSON.stringify(p)}::jsonb,revision=revision+1 WHERE id=${user.id}`,
      );
      await revoke(run, user.id);
      if (user.profile.city !== p.city)
        await run(
          sql`UPDATE carts SET lines='[]',limits='{}',version=version+1 WHERE owner=${user.id}`,
        );
      else
        await run(
          sql`UPDATE carts SET version=version+1 WHERE owner=${user.id}`,
        );
      await run(
        sql`UPDATE conversations SET state='{}' WHERE owner=${user.id}`,
      );
    });
    res.json({ profile: p, email: user.email });
  });
}
