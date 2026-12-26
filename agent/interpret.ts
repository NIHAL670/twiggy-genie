import type { Limits, Search } from "../server/contract";
import {
  avoids,
  budget,
  dietIn,
  negated,
  numerals,
  unverifiable,
} from "./phrases";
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
const plain = (t: string) =>
  t
    .replace(/[.!?।]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
export const clearsCart = (t: string) =>
  !t.trim().endsWith("?") && emptyCart.some((x) => x.test(plain(t)));
const cartQuestion = [
  /^(?:what(?:'s| is| all is)?|whats|show(?: me)?|view|see|check|open)(?: (?:is|in|inside))*(?: (?:my|the))?(?: current)? (?:cart|bag|basket)(?: now| please)?$/,
  /^(?:what do i have in )(?:my|the) (?:cart|bag|basket)$/,
  /^(?:(?:mere|mera|meri) )?(?:cart|bag|basket)(?: (?:mein|me|main))?(?: (?:kya|kitna|kitne|items?|hai|hain|dikhao|dikha do|batao))*$/,
  /^is (?:my|the) (?:cart|bag|basket) empty$/,
  /^(?:(?:mera|meri) )?(?:cart|bag|basket) khaa?li hai(?: kya)?$/,
  /^(?:what(?:'s| is)|how much is) (?:my |the )?(?:cart |current )?(?:total|bill|cart)(?: now| so far)?$/,
  /^(?:(?:mera|cart ka) )?(?:total|bill)(?: (?:kitna|kitni|kya|hua|hai|ho gaya|hoga|bana))*$/,
  /^kitna(?: (?:hua|total|hai|ho gaya|bill))+$/,
];
export const asksForCart = (t: string) =>
  cartQuestion.some((x) => x.test(plain(t)));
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
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  twelve: 12,
  ek: 1,
  do: 2,
  teen: 3,
  char: 4,
  chaar: 4,
  panch: 5,
  paanch: 5,
  chhe: 6,
  saat: 7,
  aath: 8,
  nau: 9,
  das: 10,
};
const spoken = Object.keys(words).join("|");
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
// Catalogue dishes first, then common requests it may not stock. Knowing those
// lets Genie say a dish is missing instead of quietly leaving it out.
const catalogue =
  "aloo paratha,bhel puri,butter chicken,chettinad chicken,chicken kathi roll,chilli paneer,chocolate brownie,chole bhature,crab masala,dabeli,dal makhani,egg biryani,egg fried rice,fish fry,fruit custard,grilled chicken bowl,gulab jamun,hyderabadi chicken biryani,chicken biryani,idli sambar,jeera rice,kadai paneer,kung pao chicken,lemon rice,masala dosa,medu vada,millet khichdi,mutton biryani,mysore masala dosa,paneer biryani,paneer butter masala,paneer tikka salad,pani puri,pav bhaji,peanut chikki,prawn curry,quinoa salad,rasmalai,rava upma,rogan josh,schezwan fried rice,sprouts chaat,vada pav,veg dum biryani,veg hakka noodles,veg manchurian,veg thali".split(
    ",",
  );
const sides =
  "filter coffee,coffee,chai,tea,lassi,coke,pepsi,juice,milkshake,naan,roti,raita,papad,samosa,soup,fries".split(
    ",",
  );
const longestFirst = (names: string[]) =>
  [...names].sort((a, b) => b.length - a.length).join("|");
const dishes = longestFirst([
  ...catalogue,
  ...sides,
  ..."tikka salad,fried rice,hakka noodles,manchurian,noodles,brownie,custard,dosa,idli,upma,biryani,paneer,chicken,mutton,roll,khichdi,salad,thali,chaat,paratha,prawn,sambar,rice,vada,egg curry,egg roll,chicken curry,fish curry,omelette".split(
    ",",
  ),
  ..."pizza,burger,sandwich,pasta,sushi,taco,momos,momo,ice cream".split(","),
]);
const food = RegExp(`\\b(${dishes})s?\\b`);
export function numberIn(t: string) {
  // "laga do dosa" asks for a dosa, "do dosa" for two of them.
  if (
    RegExp(
      `(?<!\\b(?:you|la|laga|de|bhej|kar|manga|mangwa|khila|dila|bana|daal) )\\bdo (?:kar|kardo|chahiye|plates?|${dishes})`,
    ).test(t)
  )
    return 2;
  const x = t.match(
    RegExp(`(?:^|\\s)(\\d{1,2}|${spoken.replace("|do|", "|")})(?=\\s|$|[.!?])`),
  )?.[1];
  return x ? (words[x] ?? Number(x)) : undefined;
}
/** "add one more" or "ek kam karo": how many to add to or take off one line. */
export function adjustment(t: string) {
  const text = plain(t.replace(food, " "));
  const n = `(\\d{1,2}|${spoken})`;
  const start =
    "^(?:(?:please|ok|okay|bhai|actually|also|and) )*(?:(?:add|order|get|give me|i want|mujhe) )?";
  const end =
    "(?: (?:of (?:it|that|those|them|the same)|please|add|kar|karo|kardo|do|dedo|de|daal|laga|chahiye|bhai|plates?))*$";
  const more = text.match(
    RegExp(
      `${start}(?:${n} (?:more|aur|extra)|aur ${n}|(another)(?: one)?)${end}`,
    ),
  );
  if (more) {
    const said = more[1] ?? more[2];
    return said ? (words[said] ?? Number(said)) : 1;
  }
  const less = text.match(
    RegExp(
      `${start}(?:(?:remove|delete|take out) ${n}|${n} (?:less|kam|hatao|hata))${end}`,
    ),
  );
  if (less) {
    const said = less[1] ?? less[2];
    return -(words[said] ?? Number(said));
  }
}
const places: [RegExp, number][] = [
  [/\b(?:first|1st|pehla|pehli|pahla|pahli|(?:option|number) 1)\b/, 0],
  [/\b(?:second|2nd|doosra|doosri|dusra|dusri|(?:option|number) 2)\b/, 1],
  [/\b(?:third|3rd|teesra|teesri|tisra|tisri|(?:option|number) 3)\b/, 2],
  [/\b(?:last|aakhri|akhri)\b/, -1],
];
/** Position in the last list shown, counting from the end when negative. */
export const position = (t: string) => places.find(([x]) => x.test(t))?.[1];
export function slots(text: string) {
  const raw = numerals(text);
  const t = raw.replaceAll(",", " ");
  const l: Limits = {},
    s: Search = {};
  const time = t.match(/(\d+)\s*(?:min(?:ute)?s?|मिनट)(?![a-z])/);
  if (time) l.max_eta_minutes = Number(time[1]);
  const price = budget(raw);
  if (price) l.max_total = price.cap;
  if (
    /\b(mild|light|less spicy|kam teekha|mirchi kam|non.spicy|not (?:too |very |so )?spicy|no spice)\b/.test(
      t,
    )
  )
    s.max_spice = 2;
  else if (/\b(spicy|hot|teekha|tikha|teekhi)\b/.test(t)) s.min_spice = 4;
  if (
    /\b(?:cheap(?:est)?|cheaper(?! than)|sast[aei]|least expensive|lowest price)\b/.test(
      t,
    )
  )
    s.sort = "price";
  else if (/\b(?:fastest|quickest|soonest|jaldi|asap)\b/.test(t))
    s.sort = "eta";
  else if (/\b(?:(?:top|best|highest)[ -]rated|best|popular)\b/.test(t))
    s.sort = "rating";
  const rating = t.match(
    /(?:rating|rated|stars?)\s*(?:above |at least )?([1-5](?:\.\d)?)/,
  );
  if (rating) s.min_rating = Number(rating[1]);
  const shop =
    t.match(/\bfrom\s+([a-z][a-z &'-]{1,50}?\s+\d+)\b/) ||
    t.match(
      /\bfrom\s+([a-z][a-z &'-]{1,40}?)(?:\s+(?:under|within|for|with|without|please)\b|$)/,
    );
  // "from street food" names a cuisine, not a restaurant.
  const named =
    shop && !cuisines.some((c) => c.toLowerCase() === shop[1]) ? shop : null;
  if (named) s.restaurant_name = named[1];
  const rid = t.match(/\br\d{3}\b/i);
  if (rid) s.restaurant_id = rid[0].toUpperCase();
  const refused = negated(
    `egg|peanut|${dishes}|${cuisines.join("|").toLowerCase()}`,
  );
  const cleaned = [named, time, rating].reduce(
    (left, found) => left.replace(found?.[0] ?? "", " "),
    raw
      .replace(price?.words ?? "", " ")
      .replace(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm|baje|o'clock)\b/g, " "),
  );
  const asked = cleaned
    .replace(refused, " ")
    // "chicken nahi" and "prawns se allergy" refuse a dish after naming it.
    .replace(
      RegExp(
        `\\b(?:${dishes})s?[\\s-]+(?:bilkul\\s+)?(?:nahi|nahin|nhi|mat|free|allerg\\w*|se (?:allergy|problem|dikkat)|kills?|makes? me)\\b`,
        "g",
      ),
      " ",
    )
    // "dal makhani with jeera rice" is two dishes, "noodles with egg" is one.
    .replace(
      RegExp(
        `\\bwith(?=\\s+(?:(?:an?|some|\\d{1,2}|${spoken})\\s+)*(?:${longestFirst([...catalogue, ...sides])})s?\\b)`,
        "g",
      ),
      ",",
    );
  const cuisine = cuisines.find(
    (c) => c !== "Biryani" && asked.includes(c.toLowerCase().replace(/s$/, "")),
  );
  if (cuisine) s.cuisine = cuisine;
  // One entry per dish joined by "and", "aur", "plus" or a comma.
  const items: { query: string; quantity: number }[] = [];
  const unnamed: string[] = [];
  for (const part of asked.split(/[,&+]|\b(?:and|aur|plus|or|ya)\b/)) {
    const query = part.match(food)?.[1];
    if (!query) {
      // A counted item we do not know, such as "1 falooda", must not vanish.
      const other = part.match(
        RegExp(
          `^\\s*(?:(?:please|order|add|get|me|i|want|mujhe)\\s+)*(?:\\d{1,2}|${spoken})\\s+(?!(?:more|less|of|each|plates?|pieces?|people|persons?|log|guests?|friends?|kids|orders?|times?|kar|karo|kardo|one|spicy|mild)\\b)([a-z]{3,}(?: [a-z]{3,})?)`,
        ),
      )?.[1];
      if (other) unnamed.push(other);
    } else if (!items.some((i) => i.query === query))
      items.push({ query, quantity: numberIn(part) ?? 1 });
  }
  if (items.length) s.query = items[0].query;
  const { allergens, unsure } = avoids(raw);
  if (allergens.length) l.allergens = allergens;
  const diet = dietIn(
    t,
    items.some((i) =>
      /chicken|mutton|fish|prawn|crab|rogan josh/.test(i.query),
    ),
  );
  if (diet) l.diet = diet;
  return {
    t,
    l,
    s,
    items,
    either:
      items.length > 1 && RegExp(`\\b(?:or|ya)\\b.*${food.source}`).test(asked),
    missing: items.length ? unnamed[0] : undefined,
    unsure,
    qty: numberIn(cleaned.replaceAll(",", " ")),
    unknown: unverifiable(t, !!allergens.length),
  };
}
