// Black-box release check. Use only a Twiggy simulator, never a real merchant.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Reply } from "../agent/genie";
import { connect, Rejected } from "../agent/client";

const url = new URL(process.env.BASE_URL || "http://127.0.0.1:3100");
assert(
  url.protocol === "https:" ||
    ["localhost", "127.0.0.1"].includes(url.hostname),
);
assert(
  !url.username &&
    !url.password &&
    !url.search &&
    !url.hash &&
    url.pathname === "/",
);
const base = url.origin;
process.env.BASE_URL = base;
const send = async (
  path: string,
  body?: unknown,
  bearer?: string,
  signal?: AbortSignal,
) => {
  const response = await fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    redirect: "error",
    signal: signal || AbortSignal.timeout(90000),
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(bearer ? { Authorization: "Bearer " + bearer } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  assert.equal(response.status, 200, path + " returned " + response.status);
  return response;
};
const health = await send("/health");
assert.equal((await health.json()).dishes, 3000);
const index = await (await send("/")).text();
assert.match(index, /<title>Twiggy/);
const entry = index.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
assert(entry);
const js = await send(entry);
assert.match(js.headers.get("content-type") || "", /javascript/);
await js.body?.cancel();
assert.equal(
  (await fetch(base + "/mcp", { method: "POST", redirect: "error" })).status,
  401,
);
console.log(
  "PASS • origin " +
    base +
    " • production web assets • 3,000 dishes • bearer required",
);
await import("./smoke");
const issue = async (budget: number) => {
  const { token } = await (
    await send("/api/eval/token", {
      city: "Bengaluru",
      diet: "veg",
      allergens: ["peanut"],
      budget,
    })
  ).json();
  assert(typeof token === "string" && token.length > 30);
  return token;
};
const user = await issue(500);
const orders = async () =>
  (await (await send("/api/orders", undefined, user)).json()).orders;
const chat = async (text: string, step?: string): Promise<Reply> => {
  const res = await send("/api/chat", { text, step, id: randomUUID() }, user);
  assert.match(res.headers.get("content-type") || "", /ndjson/);
  const body = await res.text();
  assert(
    !body.includes(user) &&
      !body.includes("confirmation_id") &&
      !body.includes("challenge_id"),
    "secret in chat stream",
  );
  const frames = body
    .trim()
    .split("\n")
    .map((x) => JSON.parse(x));
  assert(
    frames.some((x) => x.type === "tool") &&
      frames.some((x) => x.type === "delta"),
  );
  assert.equal(frames.at(-1).type, "done");
  return frames.at(-1).result;
};
const preview = await chat(
  "Order something spicy under ₹300 in 30 minutes, no peanuts, I'm vegetarian",
);
assert.equal(preview.kind, "preview");
assert.equal(preview.cart?.items[0].id, "D2114");
assert.equal(preview.cart?.total, 272);
assert.equal(preview.cart.eta_minutes, 20);
assert(preview.approval?.step);
assert.equal((await orders()).length, 0);
const placed = await chat("yes", preview.approval.step);
assert.equal(placed.kind, "placed");
assert.equal((await orders()).length, 1);
const id = placed.order!.order_id;
const ac = new AbortController();
const timeout = setTimeout(() => ac.abort(), 45000);
try {
  const res = await send("/api/events", undefined, user, ac.signal);
  assert.match(res.headers.get("content-type") || "", /event-stream/);
  const stream = res.body!.pipeThrough(new TextDecoderStream());
  let pending = "";
  const states: string[] = [];
  for await (const part of stream) {
    const lines = (pending + part).split("\n");
    pending = lines.pop() || "";
    for (const line of lines)
      if (line.startsWith("data: ")) {
        const event = JSON.parse(line.slice(6));
        assert.equal(event.order_id, id);
        states.push(event.status);
      }
    if (states.length >= 2) break;
  }
  assert.deepEqual(states.slice(0, 2), ["PLACED", "ACCEPTED"]);
} finally {
  clearTimeout(timeout);
  ac.abort();
}
console.log(
  "PASS • Genie streaming • consent • ₹272 for D2114 • SSE PLACED → ACCEPTED",
);
const client = await connect(base + "/mcp", await issue(3000));
try {
  const cart = await client.call("add_to_cart", {
    dish_id: "D0001",
    quantity: 6,
  });
  assert.equal(cart.total, 2058);
  const { confirmation_id } = await client.call("preview_order", {});
  assert(confirmation_id);
  const first = await client.call("place_order", { confirmation_id });
  assert.equal(first.code, "RECONFIRM_REQUIRED");
  assert(first.challenge_id);
  await assert.rejects(client.call("track_order", {}), Rejected);
  const second = await client.call("place_order", {
    confirmation_id,
    challenge_id: first.challenge_id,
  });
  assert(second.order_id);
  assert.equal(
    (await client.call("cancel_order", { order_id: second.order_id })).status,
    "CANCELLED",
  );
  console.log("PASS • ₹2,058 needs a second approval • cancellation");
} finally {
  await client.close();
}
