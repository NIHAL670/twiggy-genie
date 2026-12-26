import type { Profile, Limits, Dish, Search } from "./contract";
import { cities } from "./contract";
import { requireThat } from "./database";
const aliases: Record<string, string[]> = {
  peanut: [
    "peanut",
    "peanuts",
    "groundnut",
    "groundnuts",
    "moongfali",
    "mungfali",
  ],
  tree_nut: [
    "tree nut",
    "tree nuts",
    "tree_nut",
    "tree_nuts",
    "cashew",
    "almond",
    "almonds",
    "cashews",
    "walnut",
    "walnuts",
    "pistachio",
    "pistachios",
  ],
  dairy: ["dairy", "milk", "lactose"],
  gluten: ["gluten", "wheat"],
  egg: ["egg", "eggs", "anda"],
  soy: ["soy", "soya", "soybean", "soybeans"],
  shellfish: [
    "shellfish",
    "prawn",
    "prawns",
    "shrimp",
    "shrimps",
    "crab",
    "crabs",
  ],
};
export function normalize(allergens: string[]) {
  const result = new Set<string>();
  for (const item of allergens) {
    const name = item.trim().toLowerCase().replaceAll("-", " ");
    if (["nut", "nuts"].includes(name)) {
      result.add("peanut");
      result.add("tree_nut");
      continue;
    }
    const key = Object.keys(aliases).find((k) => aliases[k].includes(name));
    requireThat(
      key,
      "UNKNOWN_ALLERGEN",
      "This allergen is not tracked by the catalogue. Check with the restaurant before ordering.",
      400,
    );
    result.add(key);
  }
  return [...result].sort();
}
export function minBound(a?: number | null, b?: number | null) {
  return a == null ? (b ?? undefined) : b == null ? a : Math.min(a, b);
}
export function merge(a: Limits, b: Limits): Limits {
  const diets = ["jain", "veg", "eggetarian", "nonveg"] as const;
  return {
    diet: diets.find((d) => a.diet === d || b.diet === d),
    allergens: normalize([...(a.allergens || []), ...(b.allergens || [])]),
    max_total: minBound(a.max_total, b.max_total),
    max_eta_minutes: minBound(a.max_eta_minutes, b.max_eta_minutes),
  };
}
export function effective(p: Profile, l: Limits) {
  return merge(
    { diet: p.diet, allergens: p.allergens, max_total: p.budget ?? undefined },
    l,
  );
}
export function restrictions(
  d: Pick<
    Dish,
    "veg_type" | "jain_friendly" | "allergens" | "eta_minutes" | "price"
  >,
  l: Limits,
  qty = 1,
) {
  const errors: string[] = [];
  if (
    (l.diet === "jain" && (!d.jain_friendly || d.veg_type !== "veg")) ||
    (l.diet === "veg" && d.veg_type !== "veg") ||
    (l.diet === "eggetarian" && d.veg_type === "nonveg")
  )
    errors.push("DIET_CONFLICT");
  if (
    !Array.isArray(d.allergens) ||
    l.allergens?.some((a) => d.allergens.includes(a))
  )
    errors.push("ALLERGEN_CONFLICT");
  if (l.max_eta_minutes != null && d.eta_minutes > l.max_eta_minutes)
    errors.push("ETA_EXCEEDED");
  if (l.max_total != null && d.price * 100 * qty > l.max_total * 100)
    errors.push("BUDGET_EXCEEDED");
  return errors;
}
export function travel(p: Profile, lat: number, lng: number) {
  const [a, b, c, d] = [
    p.lat ?? cities[p.city][0],
    p.lng ?? cities[p.city][1],
    lat,
    lng,
  ].map((x) => (x * Math.PI) / 180);
  const km =
    12742 *
    Math.asin(
      Math.min(
        1,
        Math.sqrt(
          Math.sin((a - c) / 2) ** 2 +
            Math.cos(a) * Math.cos(c) * Math.sin((b - d) / 2) ** 2,
        ),
      ),
    );
  return {
    distance_km: Math.round(km * 100) / 100,
    travel_minutes: Math.ceil(km * 3),
  };
}
export function matches(d: Dish, q: Search) {
  if (
    !d.eligible ||
    d.price > (q.max_price ?? Infinity) ||
    d.rating < (q.min_dish_rating ?? 0) ||
    d.spice_level < (q.min_spice ?? 0) ||
    d.spice_level > (q.max_spice ?? 5)
  )
    return false;
  const query = q.query?.toLowerCase().trim() || "";
  const words = query.split(/\s+/);
  // One word such as "biryani" describes food. Matching it against shop names
  // would return the desserts sold at "Biryani Express 31".
  return (
    words.every((t) => d.name.toLowerCase().includes(t)) ||
    (words.length > 1 && d.restaurant_name.toLowerCase().includes(query))
  );
}
