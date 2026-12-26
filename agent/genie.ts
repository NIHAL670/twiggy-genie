import { randomUUID } from "node:crypto";
import type {
  Cart,
  Dish,
  Input,
  Name,
  Output,
  Profile,
  Limits,
  Order,
  Search,
} from "../server/contract";
import { connect, Rejected } from "./client";
import {
  yes,
  no,
  slots,
  cuisines,
  clearsCart,
  asksForOrder,
  asksForCart,
  adjustment,
  position,
} from "./interpret";
import { mode, plan, type Usage } from "./model";
export type State = {
  pending?: { id: string; step: string; proof?: string; expires: string };
  limits?: Limits;
  search?: Search;
  options?: Dish[];
  quantity?: number;
  last?: string;
  switchTo?: string;
  alternative?: string;
  awaitingCheaper?: number;
};
export type Turn = { id: string; text: string; step?: string };
export type Reply = {
  kind: string;
  text: string;
  cart?: Cart;
  choices?: Dish[];
  approval?: { step: string; second: boolean; expires: string };
  order?: Order;
  usage?: Usage;
  mode: string;
  trace: { name: string; ms: number; ok: boolean }[];
};
export async function converse(config: {
  endpoint: string;
  bearer: string;
  profile: Profile;
  state: State;
  turn: Turn;
  emit: (event: unknown) => void;
}): Promise<Reply> {
  const { state, turn, emit, profile } = config;
  const { t, s, l, qty, unknown, unsure, items, missing, either } = slots(
    turn.text,
  );
  const trace: Reply["trace"] = [];
  let cart: Cart | undefined, usage: Usage | undefined;
  const reply = (
    kind: string,
    text: string,
    extra: Partial<Reply> = {},
  ): Reply => ({ kind, text, trace, cart, usage, mode: mode(), ...extra });
  const ask = (text: string) => reply("clarify", text);
  const client = await connect(config.endpoint, config.bearer);
  async function call<N extends Name>(
    name: N,
    args: Input<N>,
  ): Promise<Output<N>> {
    if (trace.length >= 12) throw Error("Tool limit");
    emit({ type: "tool", name });
    const start = performance.now();
    let ok = false;
    try {
      const result = await client.call(name, args);
      ok = true;
      return result;
    } finally {
      const event = { name, ok, ms: Math.round(performance.now() - start) };
      trace.push(event);
      emit({ type: "result", ...event });
    }
  }
  const approve = (text: string) => {
    const pending = state.pending!;
    return reply("preview", text, {
      approval: {
        step: pending.step,
        second: !!pending.proof,
        expires: pending.expires,
      },
    });
  };
  async function preview() {
    if (!cart?.items.length)
      return ask("Your cart is empty. What should I find?");
    const p = await call("preview_order", { expected_version: cart.version });
    state.pending = {
      step: randomUUID(),
      id: p.confirmation_id!,
      expires: p.expires_at!,
    };
    const lines = p.items.map((i) => i.quantity + " × " + i.name).join(", ");
    return approve(
      `${lines} from ${p.items[0].restaurant_name}. About ${p.eta_minutes} min to ${p.destination}. ${p.requires_reconfirmation ? "Above ₹2,000, I’ll ask twice. " : ""}Place this order for ₹${p.total}?`,
    );
  }
  const cartReply = () =>
    reply(
      "cart",
      cart!.items.length
        ? `Your cart has ${cart!.items.map((i) => i.quantity + " × " + i.name).join(", ")} from ${cart!.items[0].restaurant_name}. Total ₹${cart!.total}.`
        : "Your cart is empty.",
    );
  async function update(data: Input<"add_to_cart">) {
    cart = await call("add_to_cart", {
      ...data,
      expected_version: cart!.version,
      idempotency_key: turn.id,
    });
    state.options = [];
    state.quantity = undefined;
    if (!cart.items.length) {
      state.limits = {};
      state.search = {};
      return reply("removed", "Your cart is empty.");
    }
    return preview();
  }
  const diets = ["jain", "veg", "eggetarian", "nonveg"] as const;
  const stricter = (a?: number, b?: number) =>
    a == null ? b : b == null ? a : Math.min(a, b);
  const capFor = (limits: Limits) =>
    stricter(profile.budget ?? undefined, limits.max_total);
  function filterNotice(limits: Limits) {
    const cap = capFor(limits);
    const diet = diets.find((d) => d === profile.diet || d === limits.diet);
    const avoided = new Set(
      [...profile.allergens, ...(limits.allergens || [])].map((a) =>
        a.replace("_", " ").replace(/s$/, ""),
      ),
    );
    const filters = [
      ...(diet && diet !== "nonveg" ? [diet] : []),
      ...[...avoided].map((a) => "no " + a),
      ...(cap != null ? ["up to ₹" + cap] : []),
      ...(limits.max_eta_minutes != null
        ? ["within " + limits.max_eta_minutes + " min"]
        : []),
    ];
    return filters.length ? ` Filters applied: ${filters.join(", ")}.` : "";
  }
  /** Several dishes come from one restaurant and fit the cap, or none are added. */
  async function several(limits: Limits, action: boolean) {
    if (items.length > 4)
      return ask("I can add up to four dishes at a time. Which come first?");
    const names = items.map((i) => i.query).join(" and ");
    const shop = cart!.restaurant_id ?? undefined;
    const found: Dish[][] = [];
    for (const { query, quantity } of items)
      found.push(
        (
          await call("search_restaurants", {
            ...limits,
            query,
            quantity,
            min_spice: s.min_spice,
            max_spice: s.max_spice,
            sort: s.sort,
            restaurant_id: shop,
            limit: 100,
          })
        ).dishes,
      );
    const none = items.filter((_, i) => !found[i].length).map((i) => i.query);
    if (none.length)
      return ask(
        `No eligible ${none.join(" or ")} found ${shop ? "at the restaurant in your cart" : "in " + profile.city}.${filterNotice(limits)} Your cart hasn’t changed. What should I order instead?`,
      );
    const baskets = [...new Set(found[0].map((d) => d.restaurant_id))].flatMap(
      (id) =>
        [false, true].flatMap((cheapest) => {
          const chosen: Dish[] = [];
          for (const list of found) {
            const options = list.filter(
              (d) => d.restaurant_id === id && !chosen.includes(d),
            );
            if (cheapest) options.sort((a, b) => a.price - b.price);
            if (!options.length) return [];
            chosen.push(options[0]);
          }
          return {
            chosen,
            total: chosen.reduce(
              (sum, d, i) => sum + d.price * items[i].quantity,
              cart!.total,
            ),
            rating: chosen.reduce((sum, d) => sum + d.rating, 0),
          };
        }),
    );
    if (!baskets.length)
      return ask(
        `No single restaurant in ${profile.city} has both ${names} for you.${filterNotice(limits)} An order comes from one restaurant, so which dish matters most?`,
      );
    const cap = stricter(capFor(limits), cart!.limits.max_total);
    const byPrice = [...baskets].sort((a, b) => a.total - b.total);
    const best =
      s.sort === "price"
        ? byPrice[0]
        : baskets
            .filter((b) => cap == null || b.total <= cap)
            .sort((a, b) => b.rating - a.rating || a.total - b.total)[0];
    if (!best || (cap != null && best.total > cap))
      return ask(
        `The lowest total with ${names} is ₹${byPrice[0].total}, over your ₹${cap} limit. Your cart hasn’t changed. What should I change?`,
      );
    state.options = best.chosen;
    state.quantity = undefined;
    if (!action)
      return reply(
        "suggest",
        `${best.chosen[0].restaurant_name} has ${names}. Say “order ${names}” to add them together.`,
        { choices: best.chosen },
      );
    for (const [i, dish] of best.chosen.entries())
      cart = await call("add_to_cart", {
        dish_id: dish.id,
        quantity: items[i].quantity,
        constraints: limits,
        expected_version: cart!.version,
        idempotency_key: turn.id + ":" + i,
      });
    state.options = [];
    return preview();
  }
  try {
    const view = await call("view_cart", {
      include_usual: /usual|repeat|same as last/.test(t),
    });
    const { usual, ...basket } = view;
    cart = basket;
    if (yes.test(t) && !turn.step && !state.pending && state.alternative) {
      const dish_id = state.alternative;
      delete state.alternative;
      return await update({ dish_id, quantity: 1, constraints: state.limits });
    }
    if (yes.test(t) && !turn.step && !state.pending && state.awaitingCheaper) {
      const quantity = state.awaitingCheaper;
      delete state.awaitingCheaper;
      const options = (
        await call("search_restaurants", {
          ...state.search,
          ...state.limits,
          quantity,
          limit: 3,
        })
      ).dishes;
      state.options = options;
      state.quantity = quantity;
      if (!options.length)
        return ask(
          "I can’t find a cheaper match. Would you like to change the meal?",
        );
      return reply(
        "suggest",
        "These choices fit the quantity and budget. Which would you like?",
        { choices: options },
      );
    }
    delete state.alternative;
    delete state.awaitingCheaper;
    if (yes.test(t)) {
      const pending = state.pending;
      if (!pending || (turn.step && turn.step !== pending.step))
        return ask(
          "There’s no matching approval waiting. Would you like to review the cart?",
        );
      const result = await call("place_order", {
        confirmation_id: pending.id,
        challenge_id: pending.proof,
      });
      if (result.code === "RECONFIRM_REQUIRED") {
        state.pending = {
          ...pending,
          step: randomUUID(),
          proof: result.challenge_id,
        };
        return approve(
          `This order is above ₹2,000. Confirm ₹${result.total} once more to place it?`,
        );
      }
      if (!result.order) throw Error("Placement unavailable");
      delete state.pending;
      state.options = [];
      state.last = result.order_id;
      state.limits = {};
      state.search = {};
      cart = await call("view_cart", {});
      return reply(
        "placed",
        `Order placed for ₹${result.order.receipt.total}. I’ll keep you updated here.`,
        { order: result.order },
      );
    }
    if (state.pending) {
      await call("preview_order", { revoke: true });
      delete state.pending;
    }
    if (/^(new chat|start over|new search)$/.test(t)) {
      delete state.options;
      delete state.quantity;
      delete state.switchTo;
      delete state.search;
      delete state.limits;
      return reply(
        "reset",
        "Ready for a fresh search. Existing cart restrictions still apply.",
      );
    }
    if (no.test(t)) {
      delete state.switchTo;
      return reply("declined", "No order placed. Your cart is still here.");
    }
    if (unknown)
      return reply(
        "blocked",
        "The menu cannot verify that restriction. Please check directly with the restaurant before ordering.",
      );
    if (unsure.length && !/\b(remove|delete|swap|replace|hatao)\b/.test(t)) {
      // Guessing wrong here could serve an allergen, so nothing is searched yet.
      const dish = s.query ? s.query + ", " : "";
      return ask(
        `You mentioned ${unsure.join(" and ")}. Say “${dish}no ${unsure.join(" or ")}” to avoid it, or “${dish}with ${unsure.join(" and ")}” if it’s fine.`,
      );
    }
    if (/\b(do not|don.t|never|dont)\s+cancel\b/.test(t))
      return reply("declined", "I left your order unchanged.");
    if (clearsCart(t)) {
      delete state.switchTo;
      if (!cart.items.length)
        return reply("cart", "Your cart is already empty.");
      return await update({ operation: "clear" });
    }
    const tracking = asksForOrder(t);
    if (
      tracking ||
      /\b(track|status|where is|cancel order|cancel my order)\b/.test(t)
    ) {
      // "mera order kahan hai, cancel mat karna" must only ever read.
      const cancel = !tracking && t.includes("cancel");
      const order_id =
        t.match(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/)?.[0] ||
        state.last;
      if (cancel && !order_id)
        return ask("Which order should I cancel? Choose one from Orders.");
      const order = cancel
        ? await call("cancel_order", { order_id: order_id! })
        : await call("track_order", { order_id });
      return reply(
        "status",
        `Your order is ${order.status.toLowerCase().replaceAll("_", " ")}.`,
        { order },
      );
    }
    if (
      /^(review|checkout|check out|preview|place order|order now|review cart|place my order)$/.test(
        t,
      )
    )
      return await preview();
    if (asksForCart(t)) return cartReply();
    if (/usual|repeat|same as last/.test(t)) {
      if (
        Object.keys(l).length ||
        (Object.keys(state.limits || {}).length &&
          state.limits?.allergens?.length)
      )
        return ask(
          "I need to check these new preferences first. Which dish should I look for?",
        );
      if (!profile.memory || !usual)
        return ask(
          "I don’t have a saved delivered order yet. What are you in the mood for?",
        );
      const options: Dish[] = [];
      for (const line of usual.items.slice(0, 4)) {
        const menu = await call("get_menu", {
          restaurant_id: line.restaurant_id,
        });
        const item = menu.dishes.find((x) => x.id === line.id && x.eligible);
        if (item) options.push(item);
      }
      state.options = options;
      return reply(
        "suggest",
        options.length
          ? "These favourites still match your profile. Which one would you like?"
          : "Your previous dishes are unavailable with this profile.",
        { choices: options },
      );
    }
    const prior = state.limits ?? {};
    // The latest stated budget or deadline wins for a search. Diet and allergy
    // limits only ever tighten, and the server still enforces the profile budget
    // and any limit already bound to the cart.
    const limits = (state.limits = {
      diet: diets.find((d) => d === prior.diet || d === l.diet),
      allergens: [
        ...new Set([...(prior.allergens || []), ...(l.allergens || [])]),
      ],
      max_total: l.max_total ?? prior.max_total,
      max_eta_minutes: l.max_eta_minutes ?? prior.max_eta_minutes,
    });
    const explicit = t.match(/\bd\d{4}\b/)?.[0].toUpperCase();
    const targets = cart.items.filter((i) =>
      explicit
        ? i.id === explicit
        : !s.query || i.name.toLowerCase().includes(s.query),
    );
    const target =
      targets.length === 1
        ? targets[0]
        : cart.items.length === 1 && !explicit
          ? cart.items[0]
          : undefined;
    if (
      /\b(do not|don.t|never|dont|mat karo)\s+(?:remove|delete|swap|replace|cancel|change|order|buy|clear|empty)\b/.test(
        t,
      ) ||
      // "dosa, don't add peanuts" is an order with an exclusion.
      (/\b(do not|don.t|never|dont)\s+add\b/.test(t) && !l.allergens)
    )
      return reply("declined", "I left your cart unchanged.");
    const step = adjustment(t);
    if (step && !(s.query && !targets.length)) {
      if (!cart.items.length)
        return ask("Your cart is empty. What should I find?");
      if (!target) return ask("Which item should I change?");
      const left = target.quantity + step;
      if (step > 0)
        return await update({
          dish_id: target.id,
          quantity: step,
          constraints: limits,
        });
      return await update(
        left > 0
          ? {
              dish_id: target.id,
              quantity: left,
              operation: "set",
              constraints: limits,
            }
          : { dish_id: target.id, operation: "remove" },
      );
    }
    if (/\b(remove|delete|hatao)\b/.test(t)) {
      if (!target) return ask("Which item should I remove?");
      return await update({ dish_id: target.id, operation: "remove" });
    }
    const edit =
      /\b(make (it|that)|change (it|quantity)|set quantity|(?:\d{1,2}|ek|do|teen|char|chaar|panch|paanch) (?:kar do|kardo)|quantity|double it)\b/.test(
        t,
      );
    if (edit) {
      if (!target) return ask("Which item should I change?");
      const count = t.includes("double") ? target.quantity * 2 : qty;
      if (!count) return ask("What quantity would you like?");
      return await update({
        dish_id: target.id,
        quantity: count,
        operation: "set",
        constraints: limits,
      });
    }
    if (/\b(swap|replace|less spicy|milder|mirchi kam)\b/.test(t)) {
      if (!target || !cart.restaurant_id)
        return ask("Which item should I swap?");
      const menu = await call("get_menu", {
        restaurant_id: cart.restaurant_id,
      });
      const mild = /less spicy|milder|mirchi kam/.test(t);
      const desired = t
        .split(/ for | with /)
        .slice(1)
        .join(" ");
      const query = slots(desired).s.query;
      const cap = Math.min(
        cart.limits.max_total ?? Infinity,
        limits.max_total ?? Infinity,
      );
      const remainder = cart.total - target.line_total;
      const candidates = menu.dishes.filter(
        (i) =>
          i.eligible &&
          remainder + i.price * target.quantity <= cap &&
          i.eta_minutes <= (limits.max_eta_minutes ?? Infinity) &&
          !cart!.items.some((x) => x.id === i.id) &&
          (!mild || i.spice_level < target.spice_level) &&
          (!query || i.name.toLowerCase().includes(query)),
      );
      const similar = (d: Dish) =>
        Number(/paneer/i.test(d.name) && /paneer/i.test(target.name));
      candidates.sort((a, b) => similar(b) - similar(a) || b.rating - a.rating);
      if (!candidates.length || (!mild && !query))
        return ask(
          "I can’t find an exact replacement. Which dish would you prefer?",
        );
      return await update({
        operation: "swap",
        replace_dish_id: target.id,
        dish_id: candidates[0].id,
        constraints: limits,
      });
    }
    const place = position(t);
    const choice = place == null ? undefined : state.options?.at(place);
    if (/^(switch restaurant|switch and replace)$/.test(t) && state.switchTo) {
      const id = state.switchTo;
      delete state.switchTo;
      return await update({
        dish_id: id,
        quantity: state.quantity,
        operation: "switch",
        constraints: limits,
      });
    }
    if (
      (explicit || choice) &&
      /\b(do not|don.t|never|dont|mat karo)\b/.test(t)
    )
      return reply("declined", "I left your cart unchanged.");
    if (
      explicit ||
      choice ||
      (/^(order it|add it|that one|order this)$/.test(t) &&
        state.options?.length)
    ) {
      const id = explicit || choice?.id || state.options![0].id;
      if (!/add|order|buy|choose|select|kar do/.test(t) && !choice)
        return ask("Should I add " + id + " to your cart?");
      const chosen = state.options?.find((i) => i.id === id);
      if (
        chosen &&
        cart.restaurant_id &&
        cart.restaurant_id !== chosen.restaurant_id
      ) {
        state.switchTo = id;
        return ask(
          "This is another restaurant. Say “switch restaurant” to replace your current cart?",
        );
      }
      return await update({
        dish_id: id,
        quantity: qty ?? (chosen ? state.quantity : undefined) ?? 1,
        constraints: limits,
      });
    }
    // "I don't eat meat, order biryani" is still an order.
    const instructions = t.replace(
      /\b(?:do not|don't|dont|never) (?:eat|have|take|like|drink|touch|consume|tolerate|mind|add|want to spend|spend)\b/g,
      " ",
    );
    const action =
      !/\b(do not|don.t|never|dont|mat karo|cancel|without ordering|just browse|only show)\b/.test(
        instructions,
      ) &&
      (/\b(order|add|buy|get me|send me|mangao|mangwa|chahiye|laga do|la do)\b/.test(
        t,
      ) ||
        (!!s.query &&
          !!qty &&
          !/\b(show|suggest|recommend|find|browse)\b/.test(t)));
    if (missing)
      return ask(
        `I couldn’t find “${missing}” on the menu. Your cart hasn’t changed. What should I order instead?`,
      );
    if (either)
      return ask(
        `Which would you like, ${items.map((i) => i.query).join(" or ")}?`,
      );
    if (items.length > 1) return await several(limits, action);
    emit({ type: "planning", mode: mode() });
    let model: Awaited<ReturnType<typeof plan>>;
    try {
      model = await plan(turn.text);
    } catch {
      // Planning is read-only. Preserve the trace and never guess a fallback mutation.
      return reply(
        "error",
        "I couldn’t interpret that request because the model is unavailable. Your cart hasn’t changed. Please try again.",
      );
    }
    usage = model?.usage;
    const parsed = model?.args;
    const meal =
      /\b(lunch|dinner|breakfast|snack|meal|food|khana|kuch|anything|recommend)\b/.test(
        t,
      );
    if (
      parsed &&
      !s.query &&
      !s.cuisine &&
      !s.restaurant_name &&
      !s.restaurant_id
    ) {
      const query = parsed.query.toLowerCase().trim();
      if (
        parsed.tool === "search_restaurants" &&
        query &&
        t.includes(query) &&
        !/nice|something|anything|good|food|whatever|spicy|dairy|peanut|allerg/.test(
          query,
        )
      )
        s.query = query;
      const genre = cuisines.find(
        (c) => c.toLowerCase() === parsed.cuisine.toLowerCase(),
      );
      // Only expand a semantic preference into a read. Never substitute it into checkout.
      const discovery =
        /\b(savoury|sweet|sweetheart|comfort|crunchy|coastal|protein|filling|traditional|refreshing|treat|indulgent|snacks|mithai|sweet tooth|street-style|southie|chinese-style)\b/.test(
          t,
        );
      if (genre && (t.includes(genre.toLowerCase()) || discovery))
        s.cuisine = genre;
      if (parsed.tool === "view_cart" && /\b(cart|basket|bag)\b/.test(t))
        return cartReply();
      if (parsed.tool === "clarify" && discovery && !genre && !s.query)
        return ask("Which dish or cuisine sounds good?");
    }
    if (!Object.keys(s).length && !Object.keys(l).length && !meal)
      return ask(
        /\b(hungry|bhook|bhookh|bhukh|something|nice|good|tasty|order|eat|craving|surprise|suggest)\b/.test(
          t,
        )
          ? "Would you prefer something spicy or mild?"
          : "Sorry, I didn’t understand that. Name a dish, cuisine or budget, or say “where is my order” or “clear my cart”. What would you like?",
      );
    const quantity = qty ?? 1;
    const search: Search = { ...s, ...limits, quantity, limit: 6 };
    state.search = search;
    state.quantity = quantity;
    let dishes: Dish[];
    if (
      s.restaurant_id &&
      !s.query &&
      !s.cuisine &&
      !s.min_spice &&
      s.max_spice == null &&
      !Object.keys(l).length &&
      !action
    ) {
      dishes = (
        await call("get_menu", { restaurant_id: s.restaurant_id })
      ).dishes
        .filter((i) => i.eligible)
        .slice(0, 6);
    } else dishes = (await call("search_restaurants", search)).dishes;
    if (!dishes.length) {
      state.options = [];
      if (s.restaurant_name || s.restaurant_id)
        return ask(
          "I couldn’t match an available restaurant by that name in " +
            profile.city +
            ". Which restaurant did you mean?",
        );
      // Search cannot tell an unstocked dish from a filtered one, so list the
      // active filters without blaming any of them.
      const subject =
        s.query ||
        (s.cuisine === "Desserts"
          ? "desserts"
          : s.cuisine
            ? s.cuisine + " dishes"
            : "meal");
      const notice = `No eligible ${subject} found in ${profile.city}.${filterNotice(limits)}`;
      if (quantity > 1) {
        const alternatives = await call("search_restaurants", {
          ...limits,
          query: s.query?.split(" ")[0],
          limit: 1,
        });
        const alt = alternatives.dishes[0];
        const cost = alt ? alt.price * quantity : 0;
        const max = capFor(limits);
        return ask(
          notice +
            (alt
              ? ` An alternative, ${quantity} × ${alt.name}, costs ₹${cost}${max != null && cost > max ? ", over your ₹" + max + " budget" : ""}.${cost > 2000 ? " Above ₹2,000 I need two confirmations." : ""}`
              : "") +
            " Should I find a different meal?",
        );
      }
      // Keep the requested spice level when only the dish or cuisine is missing,
      // and offer a dessert only to someone who asked for one.
      const found = await call("search_restaurants", {
        ...limits,
        ...(s.query || s.cuisine
          ? { min_spice: s.min_spice, max_spice: s.max_spice }
          : {}),
        limit: 60,
      });
      const wantsDessert =
        s.cuisine === "Desserts" ||
        /rasmalai|gulab jamun|custard|brownie|chikki|ice cream/.test(
          s.query || "",
        );
      const sweets = new Set(
        found.restaurants
          .filter((r) => r.cuisine === "Desserts")
          .map((r) => r.id),
      );
      const meals = found.dishes.filter((d) => !sweets.has(d.restaurant_id));
      const alternative = (
        wantsDessert || !meals.length ? found.dishes : meals
      ).slice(0, s.query ? 1 : 3);
      state.options = alternative;
      state.alternative = alternative[0]?.id;
      return reply(
        "alternative",
        notice +
          (alternative.length > 1
            ? " Here are some other picks. Should I add the first one?"
            : alternative.length
              ? " Would you like this alternative instead?"
              : " Would you like to change the search?"),
        { choices: alternative },
      );
    }
    state.options = dishes.slice(0, 3);
    if (
      !action ||
      (s.cuisine && !t.includes(s.cuisine.toLowerCase().replace(/s$/, "")))
    )
      return reply(
        "suggest",
        "Here are my top picks for " + profile.city + ". Which would you like?",
        { choices: state.options },
      );
    const best = dishes[0];
    if (cart.restaurant_id && best.restaurant_id !== cart.restaurant_id) {
      state.switchTo = best.id;
      return ask(
        `${best.name} is from a different restaurant. Say “switch restaurant” to replace your cart?`,
      );
    }
    return await update({ dish_id: best.id, quantity, constraints: limits });
  } catch (error) {
    if (error instanceof Rejected) {
      delete state.pending;
      if (error.code === "BUDGET_EXCEEDED") state.awaitingCheaper = qty ?? 1;
      return reply(
        "blocked",
        error.message +
          (error.code === "BUDGET_EXCEEDED"
            ? " Should I find a cheaper option?"
            : ""),
      );
    }
    throw error;
  } finally {
    await client.close();
  }
}
