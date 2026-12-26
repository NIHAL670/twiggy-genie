import assert from "node:assert/strict";
import { connect, Rejected } from "../agent/client";
import { tools } from "../server/contract";
const base = process.env.BASE_URL || "http://127.0.0.1:3100";
const login = async () => {
  const res = await fetch(base + "/api/eval/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      diet: "veg",
      allergens: ["peanut"],
      budget: 500,
      city: "Bengaluru",
    }),
  });
  assert.equal(res.status, 200);
  const data = (await res.json()) as { token: string };
  assert.deepEqual(Object.keys(data), ["token"]);
  return connect(base + "/mcp", data.token);
};
const [a, b] = await Promise.all([login(), login()]);
try {
  const list = await a.list();
  assert.deepEqual(
    list.tools.map((t) => t.name).sort(),
    Object.keys(tools).sort(),
  );
  assert.ok(list.tools.every((t) => t.inputSchema && t.outputSchema));
  const found = await a.call("search_restaurants", {
    min_spice: 4,
    max_total: 299,
    max_eta_minutes: 30,
  });
  assert.equal(found.dishes[0].id, "D2114");
  assert.equal(
    (await a.call("get_menu", { restaurant_id: "R001" })).dishes.length,
    25,
  );
  await assert.rejects(
    a.call("add_to_cart", { dish_id: "D0010" }),
    (e: Rejected) => e.code === "ALLERGEN_CONFLICT",
  );
  const cart = await a.call("add_to_cart", { dish_id: "D0001" });
  assert.equal(cart.total, 343);
  assert.equal((await b.call("view_cart", {})).total, 0);
  const confirmation_id = (await a.call("preview_order", {})).confirmation_id!;
  await assert.rejects(b.call("place_order", { confirmation_id }), Rejected);
  const order_id = (await a.call("place_order", { confirmation_id })).order_id!;
  await assert.rejects(a.call("place_order", { confirmation_id }), Rejected);
  assert.equal((await a.call("track_order", { order_id })).order_id, order_id);
  await assert.rejects(b.call("cancel_order", { order_id }), Rejected);
  assert.equal(
    (await a.call("cancel_order", { order_id })).status,
    "CANCELLED",
  );
  console.log(
    "PASS • 8 typed tools • seeded search • isolation • allergen block • checkout • replay • track • cancel",
  );
} finally {
  await a.close();
  await b.close();
}
