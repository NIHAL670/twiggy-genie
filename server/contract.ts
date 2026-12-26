import { z } from "zod";
export const cities = {
  Bengaluru: [12.9716, 77.5946],
  Mumbai: [19.076, 72.8777],
  Delhi: [28.6139, 77.209],
  Pune: [18.5204, 73.8567],
  Chennai: [13.0827, 80.2707],
  Hyderabad: [17.385, 78.4867],
};
export const city = z.enum([
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Pune",
  "Chennai",
  "Hyderabad",
]);
export const diet = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
const price = z.int().nonnegative().max(10000000);
const stars = z.number().min(0).max(5),
  spice = z.int().min(0).max(5);
const quantity = z.int().min(1).max(50);
const exclusions = z.array(z.string().trim().min(1).max(50)).max(32);
export const profile = z.strictObject({
  city,
  diet,
  allergens: exclusions.default([]),
  budget: price.nullish(),
  address: z.string().trim().min(1).max(180).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  memory: z.boolean().default(false),
});
export type Profile = z.infer<typeof profile>;
export const limits = z.strictObject({
  diet: diet.optional(),
  allergens: exclusions.optional(),
  max_total: price.optional(),
  max_eta_minutes: z.int().min(0).max(9999).optional(),
});
export type Limits = z.infer<typeof limits>;
const rid = z.string().regex(/^R\d{3}$/),
  did = z.string().regex(/^D\d{4}$/);
const restaurant = z.object({
  id: rid,
  name: z.string(),
  city,
  cuisine: z.string(),
  rating: stars,
  is_open: z.boolean(),
  open_hours: z.string(),
  price_band: z.int(),
  distance_km: z.number(),
  travel_minutes: z.int(),
});
const dish = z.object({
  id: did,
  restaurant_id: rid,
  restaurant_name: z.string(),
  name: z.string(),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: spice,
  price,
  rating: stars,
  allergens: exclusions,
  prep_minutes: z.int(),
  travel_minutes: z.int(),
  eta_minutes: z.int(),
  eligible: z.boolean(),
  blockers: z.array(z.string()),
});
export type Dish = z.infer<typeof dish>;
const line = dish.extend({ quantity, line_total: price });
export const cart = z.object({
  items: z.array(line),
  total: price,
  subtotal: price,
  fees: price,
  currency: z.literal("INR"),
  version: z.int(),
  restaurant_id: rid.nullable(),
  limits,
  eta_minutes: z.int(),
  destination: z.string(),
  blockers: z.array(z.string()),
});
export type Cart = z.infer<typeof cart>;
export const states = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;
const order = z.object({
  order_id: z.uuid(),
  status: z.enum(states),
  placed_at: z.string(),
  receipt: cart,
});
export type Order = z.infer<typeof order>;
const key = z.string().min(16).max(128);
const search = z.strictObject({
  query: z.string().max(120).optional(),
  restaurant_id: rid.optional(),
  restaurant_name: z.string().max(120).optional(),
  city: city.optional(),
  cuisine: z.string().max(60).optional(),
  veg: z.boolean().optional(),
  max_price: price.optional(),
  min_rating: stars.optional(),
  min_dish_rating: stars.optional(),
  min_spice: spice.optional(),
  max_spice: spice.optional(),
  quantity: quantity.optional(),
  sort: z.enum(["rating", "price", "eta"]).optional(),
  ...limits.shape,
  limit: z.int().min(1).max(100).optional(),
  offset: z.int().nonnegative().optional(),
});
export type Search = z.infer<typeof search>;
const mutation = z.strictObject({
  dish_id: did.optional(),
  quantity: quantity.optional(),
  operation: z
    .enum(["add", "set", "remove", "swap", "switch", "clear"])
    .optional(),
  replace_dish_id: did.optional(),
  constraints: limits.optional(),
  expected_version: z.int().nonnegative().optional(),
  idempotency_key: z.string().min(1).max(128).optional(),
});
const preview = cart.extend({
  confirmation_id: key.optional(),
  expires_at: z.string().optional(),
  requires_reconfirmation: z.boolean().optional(),
  revoked: z.boolean().optional(),
});
const approval = z.strictObject({
  confirmation_id: key,
  challenge_id: key.optional(),
});
const challenge = z.object({
  code: z.literal("RECONFIRM_REQUIRED"),
  challenge_id: key,
  total: price,
  message: z.string(),
});
const placement = z.object({
  order: order.optional(),
  order_id: z.uuid().optional(),
  status: z.enum(states).optional(),
  ...challenge.partial().shape,
});
function tool<I extends z.ZodObject, O extends z.ZodObject>(
  description: string,
  input: I,
  output: O,
) {
  return { description, input, output };
}
export const tools = {
  search_restaurants: tool(
    "Search open local restaurants. Filters must match the same eligible dish. All prices are INR. max_price is per unit, max_total covers quantity. ETA is in minutes. sort puts the best rated (default), cheapest or fastest dishes first. query matches dish names, or a restaurant name of two or more words.",
    search,
    z.object({
      restaurants: z.array(restaurant.extend({ dishes: z.array(dish) })),
      dishes: z.array(dish),
      total_matches: z.int(),
      next_offset: z.int().nullable(),
    }),
  ),
  get_menu: tool(
    "Read the local menu by restaurant_id. Only eligible dishes may be ordered. Check blockers and listed allergens.",
    z.strictObject({ restaurant_id: rid }),
    z.object({ restaurant, dishes: z.array(dish) }),
  ),
  add_to_cart: tool(
    "Add a dish or set quantity, remove, swap (replace_dish_id identifies old line), or switch restaurants with permission. clear empties the cart and is the only operation without dish_id. Bind stricter constraints. Returns the whole cart.",
    mutation,
    cart,
  ),
  view_cart: tool(
    "Read your cart. Optional include_usual returns a completed receipt only when memory is enabled. Revalidate before repeating.",
    z.strictObject({ include_usual: z.boolean().optional() }),
    cart.extend({ usual: cart.nullable().optional() }),
  ),
  preview_order: tool(
    "Preview exact cart. Show amount and destination and wait for a separate user yes before placing. Use revoke to decline.",
    z.strictObject({
      revoke: z.boolean().optional(),
      expected_version: z.int().optional(),
    }),
    preview,
  ),
  place_order: tool(
    "Only after explicit user approval of the latest preview. RECONFIRM_REQUIRED means no order yet. Ask again and send both IDs after another yes.",
    approval,
    placement,
  ),
  track_order: tool(
    "Track your order by order_id, or omit it for the latest order.",
    z.strictObject({ order_id: z.uuid().optional() }),
    order,
  ),
  cancel_order: tool(
    "Cancel your order only when explicitly requested and still PLACED or ACCEPTED.",
    z.strictObject({ order_id: z.uuid() }),
    order,
  ),
};
export type Name = keyof typeof tools;
export type Input<N extends Name> = z.input<(typeof tools)[N]["input"]>;
export type Output<N extends Name> = z.output<(typeof tools)[N]["output"]>;
