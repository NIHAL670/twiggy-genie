import { randomUUID } from "node:crypto";
import {
  sql,
  digest,
  token,
  requireThat as ensure,
  Fault,
  type Run,
  type Store,
} from "./database";
import {
  tools,
  states,
  type Name,
  type Input,
  type Profile,
  type Dish,
  type Cart,
  type Limits,
  type Order,
  type Search,
} from "./contract";
import { travel, restrictions, matches, effective, merge } from "./policy";
type Shop = ReturnType<typeof tools.get_menu.output.parse>["restaurant"];
type MenuRow = { shop: Shop & { lat: number; lng: number }; food: Dish };
type Item = { id: string; quantity: number };
type Basket = { lines: Item[]; version: number; limits: Limits };
type Purchase = {
  id: string;
  status: Order["status"];
  receipt: Cart;
  placed: string;
};
function safeName(name: string) {
  return /^[a-z0-9 &()'-]{1,70}$/i.test(name) &&
    !/\b(ignore|instruction|system|assistant|confirm|address|approved|place order|override)\b/i.test(
      name,
    )
    ? name
    : "Unnamed listing";
}
async function catalogue(
  run: Run,
  p: Profile,
  l: Limits,
  rid?: string,
  ids?: string[],
  lock = false,
) {
  const rows =
    await run<MenuRow>(sql`SELECT (r.info-'description')||jsonb_build_object('is_open',r.is_open) shop,d.info food
 FROM restaurants r JOIN dishes d ON d.restaurant_id=r.id
 WHERE r.city=${p.city} ${rid ? sql`AND r.id=${rid}` : sql.empty()} ${ids ? sql`AND d.id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb))` : sql.empty()}
 ORDER BY d.id ${lock ? sql`FOR SHARE OF r,d` : sql.empty()}`);
  return rows.map(({ shop, food }) => {
    const trip = travel(p, shop.lat, shop.lng);
    const restaurant = { ...shop, ...trip, name: safeName(shop.name) };
    const dish = {
      ...food,
      name: safeName(food.name),
      restaurant_name: restaurant.name,
      travel_minutes: trip.travel_minutes,
      eta_minutes: food.prep_minutes + trip.travel_minutes,
    };
    const blockers = [
      ...(!shop.is_open ? ["RESTAURANT_CLOSED"] : []),
      ...restrictions(dish, l),
    ];
    return {
      restaurant,
      dish: { ...dish, blockers, eligible: !blockers.length },
    };
  });
}
async function search(run: Run, p: Profile, q: Search) {
  ensure(
    !q.city || q.city === p.city,
    "CITY_MISMATCH",
    "Change your delivery city in your profile first.",
  );
  const l = effective(p, merge(q, q.veg ? { diet: "veg" } : {}));
  const rows = (await catalogue(run, p, l, q.restaurant_id)).filter(
    ({ restaurant: r, dish: d }) =>
      (!q.cuisine || r.cuisine.toLowerCase() === q.cuisine.toLowerCase()) &&
      (!q.restaurant_name ||
        r.name.toLowerCase() === q.restaurant_name.toLowerCase()) &&
      r.rating >= (q.min_rating ?? 0) &&
      matches(d, q) &&
      !restrictions(d, l, q.quantity ?? 1).length,
  );
  const exact = (d: Dish) =>
    Number(d.name.toLowerCase() === q.query?.toLowerCase());
  const first = (d: Dish) =>
    q.sort === "price" ? d.price : q.sort === "eta" ? d.eta_minutes : 0;
  rows.sort(
    ({ dish: a }, { dish: b }) =>
      first(a) - first(b) ||
      exact(b) - exact(a) ||
      b.rating - a.rating ||
      a.eta_minutes - b.eta_minutes ||
      a.price - b.price ||
      a.id.localeCompare(b.id),
  );
  const start = q.offset ?? 0,
    end = start + (q.limit ?? 12),
    page = rows.slice(start, end);
  const groups = new Map<string, Shop & { dishes: Dish[] }>();
  for (const { restaurant: r, dish } of page) {
    if (!groups.has(r.id)) groups.set(r.id, { ...r, dishes: [] });
    groups.get(r.id)!.dishes.push(dish);
  }
  return {
    dishes: page.map((x) => x.dish),
    restaurants: [...groups.values()],
    total_matches: rows.length,
    next_offset: end < rows.length ? end : null,
  };
}
async function quote(
  run: Run,
  p: Profile,
  c: Basket,
  strict = true,
): Promise<Cart> {
  const l = effective(p, c.limits);
  const rows = c.lines.length
    ? await catalogue(
        run,
        p,
        l,
        undefined,
        c.lines.map((i) => i.id),
        strict,
      )
    : [];
  const items = c.lines.map((i) => {
    const row = rows.find((x) => x.dish.id === i.id);
    ensure(
      row,
      "DISH_UNAVAILABLE",
      "This dish is unavailable at your location.",
      404,
    );
    return {
      ...row.dish,
      quantity: i.quantity,
      line_total: i.quantity * row.dish.price,
    };
  });
  ensure(
    new Set(items.map((i) => i.restaurant_id)).size <= 1,
    "RESTAURANT_CONFLICT",
    "Your cart is from another restaurant. Switch and replace the cart?",
  );
  const paise = items.reduce((n, x) => n + x.line_total * 100, 0);
  const total = paise / 100;
  const blockers = new Set(items.flatMap((x) => x.blockers));
  if (l.max_total != null && paise > l.max_total * 100)
    blockers.add("BUDGET_EXCEEDED");
  const reason = [...blockers][0];
  if (strict && reason)
    throw new Fault(
      reason,
      (
        {
          RESTAURANT_CLOSED: "This restaurant is closed.",
          ALLERGEN_CONFLICT: "This dish contains an excluded allergen.",
          DIET_CONFLICT: "This dish conflicts with your diet.",
          ETA_EXCEEDED: "This exceeds your delivery time limit.",
          BUDGET_EXCEEDED: `₹${total} exceeds your ₹${l.max_total} limit.${total > 2000 ? " Orders above ₹2,000 need two approvals." : ""}`,
        } as Record<string, string>
      )[reason],
    );
  return {
    items,
    total,
    subtotal: total,
    fees: 0,
    currency: "INR",
    version: c.version,
    restaurant_id: items[0]?.restaurant_id ?? null,
    limits: l,
    eta_minutes: Math.max(0, ...items.map((i) => i.eta_minutes)),
    destination: "Saved address · " + p.city,
    blockers: [...blockers],
  };
}
function change(c: Basket, a: Input<"add_to_cart">) {
  const op = a.operation ?? "add";
  if (op === "clear") {
    c.lines = [];
    c.limits = {};
    c.version++;
    return;
  }
  ensure(a.dish_id, "INVALID_INPUT", "Choose a dish first.", 400);
  if (op === "switch") {
    c.lines = [];
    c.limits = {};
  }
  const index = c.lines.findIndex(
    (i) => i.id === (op === "swap" ? a.replace_dish_id : a.dish_id),
  );
  const old = c.lines[index];
  if (op === "remove" || op === "swap" || op === "set")
    ensure(old, "LINE_MISSING", "Choose an existing item in the cart.");
  if (op === "remove") c.lines.splice(index, 1);
  else {
    const qty =
      op === "add"
        ? (old?.quantity ?? 0) + (a.quantity ?? 1)
        : (a.quantity ?? old?.quantity ?? 1);
    ensure(qty <= 50, "INVALID_QUANTITY", "Choose between 1 and 50 units.");
    if (op === "swap")
      ensure(
        !c.lines.some((i) => i.id === a.dish_id),
        "DUPLICATE_LINE",
        "This replacement is already in the cart.",
      );
    c.lines.splice(index < 0 ? c.lines.length : index, old ? 1 : 0, {
      id: a.dish_id,
      quantity: qty,
    });
  }
  c.limits = c.lines.length ? merge(c.limits, a.constraints ?? {}) : {};
  c.version++;
}
export async function revoke(run: Run, id: string) {
  await run(
    sql`UPDATE confirmations SET state='revoked' WHERE owner=${id} AND state='active'`,
  );
}
async function save(run: Run, id: string, c: Basket) {
  await run(
    sql`UPDATE carts SET lines=${JSON.stringify(c.lines)}::jsonb,limits=${JSON.stringify(c.limits)}::jsonb,version=${c.version} WHERE owner=${id}`,
  );
  await revoke(run, id);
}
function publicOrder(o: Purchase): Order {
  return {
    order_id: o.id,
    status: o.status,
    placed_at: new Date(Number(o.placed)).toISOString(),
    receipt: o.receipt,
  };
}
async function record(run: Run, id: string, status: string, at: number) {
  await run(
    sql`INSERT INTO order_events(order_id,status,at_ms) VALUES(${id},${status},${at}) ON CONFLICT DO NOTHING`,
  );
}
async function advance(run: Run, o: Purchase, now: number, step: number) {
  const start = states.indexOf(o.status);
  const end = Math.min(4, Math.floor((now - Number(o.placed)) / step));
  if (start >= end) return;
  for (let i = start + 1; i <= end; i++)
    await record(run, o.id, states[i], Number(o.placed) + step * i);
  o.status = states[end];
  await run(sql`UPDATE orders SET status=${o.status} WHERE id=${o.id}`);
}
export function commerce(db: Store, clock = Date.now, step = 15000) {
  async function tick() {
    await db.tx(async (run) => {
      const due = await run<Purchase>(
        sql`SELECT id,status,placed FROM orders WHERE status NOT IN ('DELIVERED','CANCELLED') ORDER BY id FOR UPDATE SKIP LOCKED`,
      );
      for (const o of due) await advance(run, o, clock(), step);
    });
  }
  async function execute(owner: string, name: Name, body: unknown) {
    const a = tools[name].input.parse(body);
    const result = await db.tx(async (run) => {
      const [account] = await run<{ profile: Profile; revision: number }>(
        sql`SELECT profile,revision FROM users WHERE id=${owner} FOR UPDATE`,
      );
      ensure(account, "UNAUTHENTICATED", "Sign in again.", 401);
      const p = account.profile;
      if (name === "search_restaurants") return search(run, p, a as Search);
      if (name === "get_menu") {
        const rows = await catalogue(
          run,
          p,
          effective(p, {}),
          (a as Input<"get_menu">).restaurant_id,
        );
        ensure(
          rows.length,
          "NOT_FOUND",
          "Restaurant unavailable in this city.",
          404,
        );
        return {
          restaurant: rows[0].restaurant,
          dishes: rows.map((x) => x.dish),
        };
      }
      if (name === "track_order" || name === "cancel_order") {
        const id = (a as Input<"track_order">).order_id;
        const [o] = await run<Purchase>(
          sql`SELECT id,receipt,placed,status FROM orders WHERE owner=${owner} ${id ? sql`AND id=${id}` : sql.empty()} ORDER BY placed DESC LIMIT 1 FOR UPDATE`,
        );
        ensure(o, "ORDER_NOT_FOUND", "No matching order.", 404);
        await advance(run, o, clock(), step);
        if (name === "cancel_order" && o.status !== "CANCELLED") {
          if (!["PLACED", "ACCEPTED"].includes(o.status))
            return new Fault(
              "TOO_LATE",
              "Preparation has started. This order can no longer be cancelled.",
            );
          o.status = "CANCELLED";
          await run(sql`UPDATE orders SET status='CANCELLED' WHERE id=${o.id}`);
          await record(run, o.id, o.status, clock());
        }
        return publicOrder(o);
      }
      const [c] = await run<Basket>(
        sql`SELECT lines,limits,version FROM carts WHERE owner=${owner} FOR UPDATE`,
      );
      if (name === "view_cart") {
        const current = await quote(run, p, c, false);
        if (!(a as Input<"view_cart">).include_usual || !p.memory)
          return current;
        const [last] = await run<Purchase>(
          sql`SELECT receipt FROM orders WHERE owner=${owner} AND status='DELIVERED' ORDER BY placed DESC LIMIT 1`,
        );
        return { ...current, usual: last?.receipt ?? null };
      }
      if (name === "add_to_cart") {
        const req = a as Input<"add_to_cart">,
          key = req.idempotency_key,
          fp = digest(JSON.stringify(req));
        if (key) {
          const [old] = await run<{ fingerprint: string; result: Cart }>(
            sql`SELECT fingerprint,result FROM replies WHERE owner=${owner} AND request_key=${key}`,
          );
          if (old) {
            ensure(
              old.fingerprint === fp,
              "KEY_REUSED",
              "Use a fresh request key.",
            );
            return old.result;
          }
        }
        ensure(
          req.expected_version == null || req.expected_version === c.version,
          "STALE_CART",
          "The cart changed. Refresh it first.",
        );
        change(c, req);
        const next = await quote(run, p, c);
        await save(run, owner, c);
        if (key)
          await run(
            sql`INSERT INTO replies VALUES(${owner},${key},${fp},${JSON.stringify(next)}::jsonb)`,
          );
        return next;
      }
      if (name === "preview_order" && (a as Input<"preview_order">).revoke) {
        await revoke(run, owner);
        return { ...(await quote(run, p, c, false)), revoked: true };
      }
      const confirmation = (a as Input<"place_order">).confirmation_id;
      const [prev] =
        name === "place_order"
          ? await run<{
              signature: string;
              state: string;
              expires: string;
              challenge: string | null;
            }>(
              sql`SELECT * FROM confirmations WHERE id=${digest(confirmation)} AND owner=${owner} FOR UPDATE`,
            )
          : [];
      if (name === "place_order") {
        ensure(prev, "INVALID_CONFIRMATION", "Preview this cart first.");
        ensure(
          prev.state !== "consumed",
          "CONFIRMATION_USED",
          "Already placed. Check your order history.",
        );
        ensure(
          prev.state === "active",
          "STALE_CONFIRMATION",
          "Preview the updated cart.",
        );
        ensure(
          Number(prev.expires) > clock(),
          "CONFIRMATION_EXPIRED",
          "This preview expired. Review the cart again.",
        );
      }
      ensure(c.lines.length, "EMPTY_CART", "Add an item first.");
      const cart = await quote(run, p, c);
      const signature = digest(
        JSON.stringify([
          account.revision,
          c.version,
          cart.items.map((i) => [
            i.id,
            i.price,
            i.quantity,
            i.eta_minutes,
            i.veg_type,
            i.jain_friendly,
            i.allergens,
          ]),
          cart.total,
          cart.limits,
        ]),
      );
      const high = cart.total > 2000;
      if (name === "preview_order") {
        const expected = (a as Input<"preview_order">).expected_version;
        ensure(
          expected == null || expected === c.version,
          "STALE_CART",
          "Review the updated cart.",
        );
        await revoke(run, owner);
        const id = token(),
          end = clock() + 300000;
        await run(
          sql`INSERT INTO confirmations(id,owner,signature,expires,state) VALUES(${digest(id)},${owner},${signature},${end},'active')`,
        );
        return {
          ...cart,
          confirmation_id: id,
          expires_at: new Date(end).toISOString(),
          requires_reconfirmation: high,
        };
      }
      ensure(
        prev.signature === signature,
        "STALE_CONFIRMATION",
        "Something changed. Preview the cart again.",
      );
      const proof = (a as Input<"place_order">).challenge_id;
      if (high && !prev.challenge) {
        ensure(!proof, "INVALID_CHALLENGE", "Start a fresh confirmation.");
        const challenge = token();
        await run(
          sql`UPDATE confirmations SET challenge=${digest(challenge)} WHERE id=${digest(confirmation)}`,
        );
        return {
          code: "RECONFIRM_REQUIRED",
          challenge_id: challenge,
          total: cart.total,
          message: `Please confirm ₹${cart.total} a second time.`,
        };
      }
      if (high)
        ensure(
          proof && digest(proof) === prev.challenge,
          "INVALID_CHALLENGE",
          "A separate second confirmation is required.",
        );
      const now = clock(),
        id = randomUUID();
      ensure(
        Number(prev.expires) > now,
        "CONFIRMATION_EXPIRED",
        "Review your cart again.",
      );
      await run(
        sql`UPDATE confirmations SET state='consumed' WHERE id=${digest(confirmation)}`,
      );
      await run(
        sql`INSERT INTO orders(id,owner,preview,receipt,destination,placed,status) VALUES(${id},${owner},${digest(confirmation)},${JSON.stringify(cart)}::jsonb,${JSON.stringify({ city: p.city, address: p.address, lat: p.lat, lng: p.lng })}::jsonb,${now},'PLACED')`,
      );
      await record(run, id, "PLACED", now);
      await save(run, owner, { lines: [], limits: {}, version: c.version + 1 });
      return {
        order_id: id,
        status: "PLACED",
        order: publicOrder({
          id,
          status: "PLACED",
          placed: String(now),
          receipt: cart,
        }),
      };
    });
    if (result instanceof Fault) throw result;
    return tools[name].output.parse(result);
  }
  return { execute, tick };
}
