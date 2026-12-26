import type { Limits } from "../server/contract";
// Turns everyday English and Hinglish into limits. Nothing here grants anything:
// the server applies the profile and these limits again on every call.
const units: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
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
};
const count = `(\\d+(?:\\.\\d+)?|${Object.keys(units).join("|")})`;
const value = (n: string) => units[n] ?? Number(n);
export function numerals(text: string) {
  return text
    .toLowerCase()
    .replaceAll("’", "'")
    .replace(/(?<=\d),(?=\d)/g, "")
    .replace(/\bdedh sau\b/g, "150")
    .replace(/\b(?:dhai|adhai) sau\b/g, "250")
    .replace(
      RegExp(
        `\\b${count}\\s+(?:hundred|sau)\\b(?:\\s+(?:and\\s+)?(fifty|pachaas|pachas)\\b)?`,
        "g",
      ),
      (_, n, half) => String(value(n) * 100 + (half ? 50 : 0)),
    )
    .replace(
      RegExp(`\\b${count}\\s+(?:thousand|hazaar|hazar)\\b`, "g"),
      (_, n) => String(value(n) * 1000),
    )
    .replace(/(?<![\w.])(\d+(?:\.\d+)?)\s?k\b/g, (_, n) =>
      String(Number(n) * 1000),
    )
    .replace(
      /\b(?:half an hour|half hour|aadha ghanta|aadhe ghante)\b/g,
      "30 minutes",
    )
    .replace(
      RegExp(`\\b${count}\\s+(?:hours?|hrs?|ghanta|ghante)\\b`, "g"),
      (_, n) => value(n) * 60 + " minutes",
    )
    .replace(/\bhalf (?:a )?dozen\b/g, "6")
    .replace(/\b(?:(?:a|one|ek) )?dozen\b/g, "12")
    .replace(/\b(?:a )?couple(?: of)?\b/g, "2");
}

const amount = "(?:₹|rs\\.?|inr|rupees?)?\\s*(\\d+(?:\\.\\d+)?)(?![\\d.]*\\d)";
const currency =
  "\\s*(?:/-|₹|rs\\b\\.?|rupees?\\b|rupaye\\b|rupay\\b|rupiya\\b|bucks\\b|inr\\b)";
const notMoney =
  "(?!\\s*(?:people|persons?|log\\b|guests?|friends?|kids|plates?|pieces?|km|kms|stars?|calories|kcal|%))";
type Money = { match: RegExp; below?: boolean; least?: number };
// Ordered from the most to the least explicit wording. `least` skips small bare
// numbers, which are quantities ("up to 2 dosas") rather than prices.
const money: Money[] = [
  {
    match: RegExp(
      `(?:\\bnot|n't|\\bdont|\\bno|\\bnever)\\b[^.,]{0,40}?\\b(?:more than|over|above|beyond|exceed(?:ing)?|cross(?:ing)?)\\s*${amount}${notMoney}`,
    ),
  },
  {
    match: RegExp(
      `\\b(?:under|below|less than|cheaper than|lower than)\\s*${amount}${notMoney}`,
    ),
    below: true,
  },
  {
    match: RegExp(
      `(?<![\\w.])${amount}(?:${currency})?\\s*(?:se kam|se neeche|se niche|ke neeche|ke niche)\\b`,
    ),
    below: true,
  },
  {
    match: RegExp(
      `(?<![\\w.])${amount}(?:${currency})?\\s*(?:ke andar|tak\\b|max\\b|maximum\\b|or less|or under|or below|ya kam|wal[aei]\\b|se (?:zyada|jyada|upar) (?:nahi|nahin|nhi|na|mat)\\b|(?:is |hai )?(?:my |mera |ka |the )?(?:max )?budget)`,
    ),
    least: 20,
  },
  {
    match: RegExp(
      `\\b(?:up ?to|within|at most|max(?:imum)?(?: of| is| hai)?|limit(?: of| is| hai)?|budget[^\\d.,]{0,20}|around|about)\\s*${amount}${notMoney}`,
    ),
    least: 20,
  },
  {
    match: RegExp(
      `\\b(?:for|in|have|have only|got|spend|spending|only|sirf|paas)\\s+${amount}${notMoney}`,
    ),
    least: 50,
  },
  {
    match: RegExp(
      `(?<!(?:above|over|more than|at least|minimum|min) ?)(?:₹|\\brs\\.?|\\binr)\\s*(\\d+(?:\\.\\d+)?)`,
    ),
  },
  {
    match: RegExp(
      `(?<!(?:above|over|more than|at least|minimum|min) ?)(?<![\\w.₹])(\\d+(?:\\.\\d+)?)${currency}`,
    ),
  },
];
/** The largest total the user will accept, and the words that said so. */
export function budget(text: string) {
  const t = text
    .replace(
      /(?:\b(?:within|in|under|below|up ?to|less than|max(?:imum)?)\s+)?\d+(?:\s*(?:-|to)\s*\d+)?\s*(?:minutes?\b|mins?\b|मिनट)/g,
      " ",
    )
    .replace(
      /\bbetween\s+(?:₹|rs\.?)?\s*\d+\s*(?:and|to|-)\s*(?:₹|rs\.?)?\s*(\d+)/g,
      "up to $1",
    );
  for (const { match, below, least } of money) {
    const found = t.match(match);
    if (!found) continue;
    const n = Number(found[1]);
    if (least && n < least && !/₹|\brs|inr|rupe|bucks/.test(found[0])) continue;
    // Menu prices are whole rupees, so "under 300" allows ₹299.
    return {
      cap: Math.max(0, below ? Math.ceil(n) - 1 : Math.floor(n)),
      words: found[0],
    };
  }
}

const nots =
  "(?:no|not|without|avoid|exclude|except|skip|bina|never|hate|allergic to|(?:don't|dont|do not|doesn't|does not|can't|cant|cannot|can not)(?: (?:eat|have|want|take|like|touch|consume|tolerate|digest))?)";
const refused = "(?:nahi|nahin|nhi|mat)\\b";
export const negated = (words: string) =>
  RegExp(`\\b${nots}\\s+(?:any\\s+|the\\s+|more\\s+)*(?:${words})\\b`, "g");
/** `meatDish` is true when the user asked for a dish that is itself meat. */
export function dietIn(t: string, meatDish: boolean): Limits["diet"] {
  const meat = "meat|non[ -]?veg(?:etarian)?";
  const cuts = "chicken|mutton|lamb|beef|pork|keema|gosht";
  const no = (words: string) =>
    negated(words).test(t) ||
    RegExp(`\\b(?:${words})\\s+(?:bilkul\\s+)?${refused}`).test(t);
  const veg =
    /\b(?:veg|veggie|vegetarians?|shakahari|niramish|meatless|meat[ -]free)\b/.test(
      t
        .replace(/non[ -]?veg(etarians?)?/g, "")
        .replace(/\bnot (?:a |an |pure )?veg(etarian)?\b/g, ""),
    ) || no(meat);
  const eggs =
    /\beggetarian|\b(?:eggs?|anda) (?:is |are )?(?:ok|okay|fine|allowed|chalega|chalegi)\b/.test(
      t,
    );
  if (/\bjain\b/.test(t)) return "jain";
  if (/\beggetarian/.test(t) || (veg && eggs)) return "eggetarian";
  if (veg) return "veg";
  // The catalogue has no "no chicken" flag. Leaving out all meat is the
  // strictest limit the server can enforce for it.
  if (no(cuts) && !meatDish) return "eggetarian";
}

const tracked: [string[], string][] = [
  [
    ["tree_nut"],
    "tree[ _-]?nuts?|cashews?|kaju|almonds?|badaam|badam|walnuts?|akhrot|pistachios?|pista",
  ],
  [["peanut"], "peanuts?|groundnuts?|moongfali|mungfali|moongphali|mungphali"],
  [["peanut", "tree_nut"], "nuts?"],
  [["dairy"], "dairy|milk|doodh|dudh|lactose"],
  [["gluten"], "gluten|wheat|gehu|gehun|coeliac|celiac"],
  [["egg"], "eggs?|eggless|anda|ande"],
  [["soy"], "soy|soya|soybeans?"],
  [["shellfish"], "shellfish|shrimps?|crabs?|prawns?|jhinga|lobsters?"],
];
// Ordinary ingredients. They matter only when the user clearly refuses them.
const implied: [string[], string][] = [
  [["dairy"], "cheese|butter|ghee|cream|curd|dahi|yogh?urt|malai|paneer"],
  [["soy"], "tofu"],
  [["gluten"], "maida"],
];
const lookup = (list: [string[], string][], word: string) =>
  list.find(([, words]) => RegExp(`^(?:${words})$`).test(word))?.[0];
const mention = RegExp(
  `\\b(?:${[...tracked, ...implied].map(([, words]) => words).join("|")})\\b`,
  "g",
);
const namedDish =
  /\b(?:egg (?:biryani|fried rice|roll|curry|bhurji)|prawn (?:curry|biryani)|crab masala|peanut chikki|paneer (?:biryani|tikka salad|butter masala)|(?:kadai|chilli) paneer|butter chicken|ice cream)\b/g;
const always = /^(?:lactose|coeliac|celiac|eggless)$/;
const refusesBefore =
  /(?:^|[\s(])(?:no|without|w\/o|avoid\w*|exclud\w*|skip|hold|minus|bina|except|free (?:of|from)|allerg\w*|intoleran\w*|sensitiv\w*|react\w*|cannot|cant|can not|\w+n't|dont|do not|does not|not|never|nothing|none|neither|get rid of|hate|dislike|unable|stay away|leave out|leave off|take out|problem|issue|trouble|careful|zero)((?:\s+[\w'-]+){0,5})\s*$/;
const refusesClosely =
  /\b(?:no|without|avoid|exclude|skip|bina|minus|allerg\w* to|(?:can't|cant|cannot|can not|don't|dont|do not|never) (?:eat|have|take|tolerate|digest))(?:\s+(?:any|the|or|and|more|extra|much))*\s*$/;
const refusesAfter =
  /^\s*-?\s*(?:products?\s+|items?\s+|sauce\s+|dishes\s+)?(?:(?:is|are|se|ka|ki|ke|ko|bilkul|mujhe|really|also|always)\s+)*(?:free\b|allerg|intoleran|sensitiv|nahi|nahin|nhi|mat\b|na\b|prohibited|not (?:allowed|ok|okay|good|for me)|(?:a |an )?(?:big )?(?:problem|issue|no)\b|makes? me|gives? me|upsets?|hurts?|kills?|triggers?|causes?|disagrees?|(?:don't|doesn't) (?:agree|suit)|out\b|dikkat)/;
const wantedBefore =
  /\b(?:with|add|extra|want|like|love|craving|some|get|order|include|including)\s+(?:(?:an?|some|extra|the|more|\d+)\s+)*$/;
const wantedAfter =
  /^\s*(?:is |are )?(?:ok|okay|fine|allowed|chalega|chalegi|rolls?|curry|masala|dosa|bhurji|rice|biryani|shake|sauce|gravy|fry|thali|noodles|paratha|chaat|dish|dishes|wala|wali)\b/;
/**
 * Allergens the user refuses. A tracked allergen that is neither refused nor
 * asked for goes to `unsure`, so Genie asks instead of dropping it.
 */
export function avoids(text: string) {
  const t = noAllergy(text)
    .replaceAll(":", " ")
    .replace(
      /\b(?:not|no|non|less|without)[ -](?:too |very |so |much )?(?:spicy|spice|hot|teekha|tikha|mirchi)\b/g,
      " ",
    )
    .replace(
      /\b(?:don't|dont|do not|never)\s+(?:remove|delete|swap|replace|cancel|change|clear|empty)\b/g,
      " ",
    )
    .replace(namedDish, (dish, at: number, all: string) =>
      RegExp(`\\b${nots}\\s+(?:any\\s+|the\\s+)?$`).test(all.slice(0, at))
        ? dish
        : " ",
    );
  const refusedOnes = new Set<string>(),
    unsure = new Set<string>();
  // "peanuts, cashews or dairy" is one group, so one refusal covers all of it.
  const groups: { words: string[]; start: number; end: number }[] = [];
  for (const m of t.matchAll(mention)) {
    const end = m.index + m[0].length;
    const last = groups.at(-1);
    if (
      last &&
      /^(?:\s|[,/&]|\b(?:and|or|nor|aur|ya|any|products?)\b)*$/.test(
        t.slice(last.end, m.index),
      )
    ) {
      last.words.push(m[0]);
      last.end = end;
    } else groups.push({ words: [m[0]], start: m.index, end });
  }
  const edge = /[,.;!?\n]|\b(?:but|lekin|magar)\b/;
  for (const { words, start, end } of groups) {
    const before = t.slice(0, start).split(edge).at(-1)!,
      after = t.slice(end).split(edge)[0];
    const cue = before.match(refusesBefore);
    const refusing =
      refusesAfter.test(after) ||
      // Hinglish refuses at the end, as in "doodh wali cheez mat dena".
      /\b(?:nahi|nahin|nhi|mat)\b/.test(after) ||
      (!!cue &&
        (!/\bwith\b/.test(cue[1]) ||
          /\b(?:nothing|problem|issue|trouble|careful|badly|ok|okay|fine|good|well)[\w' ]* with\b/.test(
            cue[0],
          )));
    for (const word of words) {
      const known = lookup(tracked, word);
      if (known) {
        if (refusing || always.test(word))
          known.forEach((a) => refusedOnes.add(a));
        else if (!wantedBefore.test(before) && !wantedAfter.test(after))
          unsure.add(word);
      } else if (refusesClosely.test(before) || refusesAfter.test(after))
        lookup(implied, word)!.forEach((a) => refusedOnes.add(a));
    }
  }
  return { allergens: [...refusedOnes].sort(), unsure: [...unsure] };
}
// "No allergies" answers the question. "No allergy to X" still names X.
const noAllergy = (t: string) =>
  t.replace(
    /\b(?:(?:not|isn't) allergic(?: to anything)?|(?:no|don't have any|do not have any|don't have) (?:food |known )?allerg(?:y|ies)|koi allergy nahi(?: hai)?)\b(?! (?:to|se)\b)/g,
    " ",
  );
/** Restrictions the catalogue has no data for. Genie refuses to guess. */
export function unverifiable(text: string, recognised: boolean) {
  const t = noAllergy(text);
  const untracked =
    "sesame|mustard|fish|seafood|garlic|onions?|celery|coconut|tomato(?:es)?|mushrooms?|lentils?|peach|corn|honey|peppers|kiwi|lupin|sulph?ites?|sulfites?";
  return (
    /\b(?:vegan|sattvik|satvik|satwik|sattvic|vrat|upvas|halal|kosher|keto)\b/.test(
      t,
    ) ||
    negated(untracked).test(t) ||
    (/\b(?:allerg\w*|intoleran\w*|without|no|exclude|avoid|bina|makes? me|react)\b/.test(
      t,
    ) &&
      /\b(?:sesame|mustard|celery|coconut|kiwi|lupin|sulph?ites?|sulfites?|honey|tomato(?:es)?|mushrooms?|onions?|garlic)\b/.test(
        t,
      )) ||
    (!recognised &&
      /\ballerg|\bintoleran|\bmakes? me (?:\w+ )?(?:sick|ill|unwell)\b|\breact(?:ion)?s? (?:\w+ )?to\b/.test(
        t,
      ))
  );
}
