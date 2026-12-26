import type { Limits, Search } from "../server/contract";
export const yes =
  /^(?:yes|yep|yeah|confirm|confirm order|place it|go ahead|haan|ha|han|हाँ|yes please|yes confirm)[.! ]*$/i;
export const no =
  /^(?:no|nope|decline|nah|nahi|nahin|cancel|नहीं|stop|no thanks)[.! ]*$/i;
// These patterns are anchored so questions and refusals, such as "is my cart
// empty?" or "cart khali mat karo", never clear anything.
const emptyCart = [
  /^(?:please |pls )?(?:empty|clear|reset)(?: (?:my|the|whole|entire))* (?:cart|bag|basket)(?: please)?$/,
  /^(?:(?:please|pls|mera|meri|poora|pura|puri) )*(?:cart|bag|basket)(?: ko)? (?:khali|khaali|saaf|empty|clear)(?: (?:karo|kardo|kar do|kar de|kar dijiye|kijiye))?(?: (?:please|pls|na|bhai|yaar))*$/,
  /^(?:please |pls )?(?:remove|delete) (?:everything|all(?: items)?)(?: from (?:my |the )?(?:cart|bag|basket))?$/,
  /^(?:sab|sab kuch|saara|sara)(?: items?)? (?:hatao|hata do|hatado|remove karo|remove kar do)$/,
];
export const clearsCart = (t: string) => {
  const plain = t.replace(/[.!।]+$/, "").trim();
  return emptyCart.some((x) => x.test(plain));
};
// "khana kahan se order karu" asks where to buy, so "kahan se" is not tracking.
export const asksForOrder = (t: string) =>
  /\b(?:order|delivery|khana)\b/.test(t) &&
  /\b(?:(?:kahan|kahaan|kaha|kidhar)\b(?! se\b)|where.?s\b|kab (?:tak )?(?:aayega|aayegi|ayega|ayegi|aaega|milega|milegi|pahunchega|pahuchega)\b)/.test(
    t,
  );
const words: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  ten: 10,
  ek: 1,
  do: 2,
  teen: 3,
};
export function numberIn(t: string) {
  const x = t.match(
    /(?:^|\s)(\d{1,2}|one|two|three|four|five|six|ten|ek|teen)(?=\s|$|[.!])/i,
  )?.[1];
  return /\bdo (kar|kardo|chahiye|dosa|paneer|biryani)/.test(t)
    ? 2
    : x
      ? (words[x] ?? Number(x))
      : undefined;
}
export const cuisines = [
  "South Indian",
  "North Indian",
  "Chinese",
  "Street Food",
  "Healthy",
  "Desserts",
  "Seafood",
  "Biryani",
];
const food =
  /\b(?:mysore masala dosa|hyderabadi chicken biryani|chettinad chicken|schezwan fried rice|grilled chicken bowl|chicken biryani|paneer biryani|egg biryani|veg dum biryani|mutton biryani|egg fried rice|fried rice|prawn curry|chicken kathi roll|tikka salad|paneer butter masala|kadai paneer|chilli paneer|masala dosa|lemon rice|jeera rice|butter chicken|gulab jamun|fruit custard|pav bhaji|pani puri|bhel puri|vada pav|crab masala|rava upma|medu vada|dal makhani|chole bhature|aloo paratha|peanut chikki|fish fry|hakka noodles|sprouts chaat|manchurian|noodles|brownie|rasmalai|dosa|idli|upma|biryani|paneer|chicken|roll|khichdi|salad|thali|chaat|paratha|prawn|sambar|pizza|burger|sandwich|pasta|sushi|taco|momos|ice cream)s?\b/;
export function slots(text: string) {
  const t = text
    .toLowerCase()
    .replace(/(?<=\d),(?=\d)/g, "")
    .replaceAll(",", " ")
    .replace(/\bbiryanis\b/g, "biryani")
    .replace(/\bdosas\b/g, "dosa");
  const l: Limits = {},
    s: Search = {};
  const allergies: string[] = [];
  const a = t.replace(/\btree[ _-]?nuts?\b/g, "tree_nut");
  const excluded =
    /\b(peanuts?|groundnuts?|walnuts?|pistachios?|lactose|soybeans?|moongfali|mungfali|tree_nut|nuts?|eggs?|milk|dairy|soy|soya|shellfish|shrimps?|crabs?|prawns?|gluten|wheat|cashews?|almonds?)\b/g;
  for (const m of a.matchAll(excluded)) {
    const before = a.slice(0, m.index),
      after = a.slice(m.index! + m[0].length);
    if (
      /(?:no |no more |without |allerg\w* (?:to )?|avoid |exclude |skip |bina |minus |allergies include |allergy is |free of |cannot eat |can't eat |don't eat )(?:[\w-]+ ){0,3}$/.test(
        before,
      ) ||
      /^[- ]*(?:free|allerg|bilkul nahi|nahi|se allergy|prohibited)/.test(after)
    )
      allergies.push(m[0]);
  }
  if (allergies.length) l.allergens = allergies;
  if (/\bjain\b/.test(t)) l.diet = "jain";
  else if (/\beggetarian/.test(t)) l.diet = "eggetarian";
  else if (
    /\b(veg|vegetarian|shakahari|meatless)\b/.test(
      t.replace(/non[ -]?veg(etarian)?/g, ""),
    )
  )
    l.diet = "veg";
  const moneyText = t.replace(
    /\b(?:within|in|under|below|up to|less than|maximum|max)\s+\d+\s*(?:minutes?|mins?)\b/g,
    " ",
  );
  const price =
    moneyText.match(
      /(under|below|less than|up to|upto|within|budget(?: of)?|at most|max(?:imum)?|around|no more than)\s*(?:₹|rs\.?|inr)?\s*(\d+)/,
    ) ||
    moneyText.match(/(₹|rs\.?|inr)\s*(\d+)/) ||
    moneyText.match(/()(\d+) (?:ke andar|rupees|rupaye)/);
  if (price)
    l.max_total = Math.max(
      0,
      Number(price[2]) -
        Number(["under", "below", "less than"].includes(price[1])),
    );
  const time = t.match(/(\d+)\s*(?:min(?:ute)?s?|mins|minute|मिनट)\b/);
  if (time) {
    l.max_eta_minutes = Number(time[1]);
    if (
      price &&
      price[2] === time[1] &&
      price[0].endsWith(time[1]) &&
      t.includes(price[0] + time[0].slice(time[1].length))
    )
      delete l.max_total;
  }
  if (
    /\b(mild|light|less spicy|kam teekha|mirchi kam|non.spicy|not spicy|no spice)\b/.test(
      t,
    )
  )
    s.max_spice = 2;
  else if (/\b(spicy|hot|teekha|tikha|teekhi)\b/.test(t)) s.min_spice = 4;
  const rating = t.match(
    /(?:rating|rated|stars?)\s*(?:above |at least )?([1-5](?:\.\d)?)/,
  );
  if (rating) s.min_rating = Number(rating[1]);
  const cleaned = t.replace(
    /\b(?:no|without|avoid|exclude|allergic to)\s+(?:egg|chicken|peanut|paneer|prawn)s?\b/g,
    "",
  );
  const phrase = cleaned.match(food)?.[0];
  if (phrase) s.query = phrase;
  const cuisine = cuisines.find(
    (c) => c !== "Biryani" && t.includes(c.toLowerCase().replace(/s$/, "")),
  );
  if (cuisine) s.cuisine = cuisine;
  const named =
    t.match(/\bfrom\s+([a-z][a-z &'-]{1,50}?\s+\d+)\b/) ||
    t.match(
      /\bfrom\s+([a-z][a-z &'-]{1,40}?)(?:\s+(?:under|within|for|with|without|please)\b|$)/,
    );
  if (named) s.restaurant_name = named[1];
  const rid = t.match(/\br\d{3}\b/i);
  if (rid) s.restaurant_id = rid[0].toUpperCase();
  const qty = numberIn(
    t
      .replace(named?.[0] || "", "")
      .replace(price?.[0] || "", "")
      .replace(time?.[0] || "", "")
      .replace(rating?.[0] || "", ""),
  );
  return {
    t,
    l,
    s,
    qty,
    unknown:
      /\b(allergic to|allergy to|without|no)\s+(?:sesame|mustard|fish|garlic|onion|celery|coconut|tomato|mushroom|lentil|peach|corn|celery|mushrooms|tomatoes|garlic|honey|peppers)|\bvegan\b/.test(
        t,
      ) ||
      (/\b(?:allerg\w*|without|no|exclude|avoid|bina)\b/.test(t) &&
        /\b(sesame|mustard|celery|coconut|kiwi|lupin|sulphites?|sulfites?|honey|tomatoes?|mushrooms?|onions?|garlic)\b/.test(
          t,
        )) ||
      (/\ballerg/.test(t) && !allergies.length),
  };
}
