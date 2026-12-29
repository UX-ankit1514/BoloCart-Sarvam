// Typed-command and demo-voice parser (deterministic, rule-based — NO AI).
// Turns a Hindi / English / Hinglish transcript into the same OrderActions an
// interpreted Sarvam turn produces, so every path shares the identical
// server-side validation, catalog resolution and pricing.
import type { ItemInput, OrderAction } from "./order-actions";
import type { OverrideKind, PackSize, SpokenUnit } from "./types";
import { normalizeText, phoneticWord } from "./text";
import { measureToBase } from "./units";

export interface ParseResult {
  actions: OrderAction[];
  intent: "items" | "summary" | "undo" | "empty";
  heard: string;
}

// ── lexicon (keys are reduced with phoneticWord at load time) ──────────────

const lex = <T>(entries: Record<string, T>): Map<string, T> => {
  const m = new Map<string, T>();
  for (const [k, v] of Object.entries(entries)) m.set(phoneticWord(k), v);
  return m;
};

const NUMBER_WORDS = lex<number>({
  ek: 1, ik: 1, one: 1, do: 2, two: 2, teen: 3, three: 3, char: 4, chaar: 4, four: 4,
  paanch: 5, panch: 5, five: 5, chhe: 6, chhah: 6, che: 6, chah: 6, cheh: 6, six: 6,
  saat: 7, seven: 7, aath: 8, eight: 8, nau: 9, nine: 9, das: 10, dus: 10, ten: 10,
  gyarah: 11, gyara: 11, eleven: 11, barah: 12, bara: 12, twelve: 12, terah: 13, thirteen: 13,
  chaudah: 14, fourteen: 14, pandrah: 15, fifteen: 15, solah: 16, sixteen: 16, satrah: 17,
  seventeen: 17, atharah: 18, eighteen: 18, unnis: 19, nineteen: 19, bees: 20, twenty: 20,
  pachees: 25, pachchis: 25, tees: 30, thirty: 30, chalis: 40, chaalis: 40, forty: 40,
  pachas: 50, pachaas: 50, fifty: 50, sixty: 60, sattar: 70, seventy: 70, assi: 80, eighty: 80,
  nabbe: 90, ninety: 90,
});

const MULTIPLIERS = lex<number>({ sau: 100, so: 100, hundred: 100, hazaar: 1000, hazar: 1000, thousand: 1000 });

const FRACTIONS = lex<number>({
  aadha: 0.5, adha: 0.5, aadhi: 0.5, adhi: 0.5, aadhe: 0.5, half: 0.5,
  pauna: 0.75, paune: 0.75, sawa: 1.25, sava: 1.25, dedh: 1.5, derh: 1.5, der: 1.5,
  dhai: 2.5, dhaai: 2.5, adhai: 2.5, dhaee: 2.5,
});

const SAADHE = new Set(["saadhe", "sadhe", "sade", "saade"].map(phoneticWord));

type UnitToken = SpokenUnit | "paav";
const UNITS = lex<UnitToken>({
  kilo: "kg", kg: "kg", kgs: "kg", kilogram: "kg", kilograms: "kg", kilos: "kg", kilu: "kg",
  gram: "g", grams: "g", gm: "g", gms: "g", g: "g", graam: "g", gr: "g",
  litre: "l", liter: "l", litres: "l", liters: "l", ltr: "l", lt: "l", l: "l", litar: "l", leetar: "l",
  ml: "ml", millilitre: "ml", milliliter: "ml", mili: "ml", milli: "ml",
  packet: "packet", packets: "packet", pkt: "packet", pack: "packet", packs: "packet", paket: "packet",
  pakit: "packet", paiket: "packet", pouch: "packet", packeet: "packet",
  bottle: "bottle", bottles: "bottle", botal: "bottle", bottal: "bottle", botle: "bottle",
  piece: "piece", pieces: "piece", pc: "piece", pcs: "piece", nag: "piece", dabba: "piece",
  dabbe: "piece", box: "piece", can: "piece", cans: "piece",
  paav: "paav", pav: "paav", pao: "paav", pau: "paav", quarter: "paav",
});

const RUPEE = new Set(["rupaye", "rupay", "rupee", "rupees", "rupaiya", "rupiya", "rupaya", "rs", "rupe", "inr", "rupye", "rupiye", "rupaiye", "rupees"].map(phoneticWord));
const WALA = new Set(["wala", "wali", "wale", "vala", "vali", "vale", "waala", "waali", "waale"].map(phoneticWord));
const KA = new Set(["ka", "ki", "ke", "worth"].map(phoneticWord));
const RATE_MARKERS = new Set(["per", "prati", "rate", "bhav", "bhaav", "hisab", "hisaab", "each", "har"].map(phoneticWord));
const JOINERS = new Set(["aur", "and", "phir", "fir", "then", "plus", "tatha", "&"].map(phoneticWord));
const NEGATIONS = new Set(["nahi", "nahin", "nai", "nahee", "no", "not"].map(phoneticWord));
const CORRECTIONS = new Set(["actually", "matlab", "sorry", "galti", "instead", "balki", "rather"].map(phoneticWord));
const WANT = new Set(["chahiye", "chaiye", "chahie", "chahiya", "want", "needed"].map(phoneticWord));
const REMOVE_VERBS = new Set(["hata", "hatao", "hatado", "hataiye", "hatana", "nikal", "nikalo", "nikaal", "nikaalo", "remove", "delete", "cancel", "mat"].map(phoneticWord));
const ADD_VERBS = new Set(["add", "ad", "jodo", "jod", "likho", "likh", "dalo", "daalo", "dena", "dedo", "dijiye", "dijie", "chahiye", "chaiye", "chahie", "give", "include", "lagao", "laga"].map(phoneticWord));
const SET_VERBS = new Set(["kar", "karo", "kardo", "kardijiye", "kijiye", "kijie", "change", "make", "badlo", "badal", "set", "karna"].map(phoneticWord));
const VERB_STEMS_BEFORE_DO = new Set(["kar", "de", "daal", "dal", "hata", "jod", "likh", "nikal", "nikaal", "badal", "laga", "rakh"].map(phoneticWord));
const MORE = new Set(["more", "extra", "aur"].map(phoneticWord));
const UNDO = new Set(["undo", "wapas", "vapas", "wapis", "pichla", "pichhla", "previous", "last"].map(phoneticWord));
const TOTAL = new Set(["total", "kitna", "kitne", "kitni", "hisab", "hisaab", "kul", "sum", "amount"].map(phoneticWord));
const FILLERS = new Set(
  [
    "please", "plz", "pls", "bhai", "bhaiya", "bhaiyya", "ji", "sir", "madam", "bhi", "also", "the", "of", "some", "a", "an",
    "to", "toh", "mein", "me", "main", "isme", "usme", "order", "item", "items", "hai", "hain", "ho", "hua", "hue", "gaya",
    "aaj", "aaye", "aaya", "aayi", "aaye", "mila", "mile", "received", "stock", "naya", "new", "bas", "ok", "okay", "haan",
    "achha", "accha", "theek", "thik", "yaar", "customer", "ko", "se", "for", "with", "liye", "wo", "woh", "yeh", "ye",
    "kya", "na", "abhi", "now", "just", "only", "sirf", "de", "it", "is", "in",
    // relative "jo" as in "aata jo 60 rupaye kilo hai" (seen in a live call, 29 Nov 2026)
    "jo",
    // how it is sold, not what: "loose chawal"
    "loose",
  ].map(phoneticWord),
);

// ── tokens & quantities ─────────────────────────────────────────────────────

interface Qty {
  value: number;
  unit: UnitToken | null;
  wala: boolean; // "70 gram wali" → pack-size statement
}

interface Clause {
  product: string | null;
  qtys: Qty[];
  rate: { paise: number; unit: SpokenUnit | null } | null;
  total: number | null; // paise
  priceHint: number | null; // paise ("20 rupaye wala")
  variantHint: string | null;
  verbs: { add: boolean; remove: boolean; set: boolean; more: boolean };
  negated: boolean;
  correction: boolean;
}

const MAX_TRANSCRIPT = 600;

export function parseTranscript(transcript: string): ParseResult {
  const raw = transcript.slice(0, MAX_TRANSCRIPT);
  const heard = raw.trim();
  const whole = normalizeText(raw);
  if (!whole) return { actions: [], intent: "empty", heard };

  const wholeTokens = whole.split(" ").map(phoneticWord);
  const hasDigitsOrNumbers = wholeTokens.some((t) => isNumberish(t));
  if (wholeTokens.some((t) => t === phoneticWord("undo")) || (wholeTokens.some((t) => UNDO.has(t)) && wholeTokens.some((t) => REMOVE_VERBS.has(t) || t === phoneticWord("karo")) && wholeTokens.length <= 5)) {
    return { actions: [{ type: "undo" }], intent: "undo", heard };
  }
  if (wholeTokens.some((t) => TOTAL.has(t)) && !hasDigitsOrNumbers && wholeTokens.length <= 6) {
    return { actions: [{ type: "get_summary" }], intent: "summary", heard };
  }

  // Split on punctuation first (before normalization strips it).
  const chunks = raw
    .split(/[,;!?।\n…]+|(?<![0-9])\.(?![0-9])|\.{2,}/)
    .map((c) => c.trim())
    .filter(Boolean);

  const clauses: Clause[] = [];
  let correctionPending = false;
  for (const chunk of chunks) {
    const tokens = tokenize(chunk);
    for (const part of splitJoiners(tokens)) {
      // Split each part at negations: everything before the last negation is "wrong".
      const negIdx = lastIndexWhere(part, (t, i) => NEGATIONS.has(key(t)) && !WANT.has(key(part[i + 1] ?? "")));
      const wantNeg = part.some((t, i) => NEGATIONS.has(key(t)) && WANT.has(key(part[i + 1] ?? "")));
      if (wantNeg) {
        const clause = parseClause(part.filter((t) => !NEGATIONS.has(key(t)) && !WANT.has(key(t))));
        clause.verbs.remove = true;
        clauses.push(clause);
        continue;
      }
      if (negIdx >= 0) {
        const before = part.slice(0, negIdx).filter((t) => !NEGATIONS.has(key(t)));
        const after = part.slice(negIdx + 1);
        if (before.length) {
          const neg = parseClause(before);
          neg.negated = true;
          clauses.push(neg);
        }
        if (after.length) {
          const fixed = parseClause(after);
          fixed.correction = true;
          clauses.push(fixed);
        } else {
          correctionPending = true;
        }
        continue;
      }
      const corrIdx = part.findIndex((t) => CORRECTIONS.has(key(t)));
      if (corrIdx >= 0) {
        const before = part.slice(0, corrIdx);
        if (before.length) clauses.push(parseClause(before));
        const after = part.slice(corrIdx + 1);
        if (after.length) {
          const fixed = parseClause(after);
          fixed.correction = true;
          clauses.push(fixed);
        } else correctionPending = true;
        continue;
      }
      const clause = parseClause(part);
      if (correctionPending) {
        clause.correction = true;
        correctionPending = false;
      }
      clauses.push(clause);
    }
  }

  const merged = mergeClauses(clauses);
  const actions = toActions(merged);
  return { actions, intent: actions.length ? "items" : "empty", heard };
}

function tokenize(text: string): string[] {
  const norm = normalizeText(text)
    .replace(/₹\s*/g, " ₹")
    .replace(/(\d)\s*(kg|g|gm|gms|ml|l|ltr)\b/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
  const out: string[] = [];
  const words = norm.split(" ").filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.startsWith("₹") && /\d/.test(w)) {
      out.push("₹", w.slice(1));
      continue;
    }
    out.push(w);
  }
  // keep original word for product text, phonetic key for lookups
  return out.map((w) => (w === "₹" || /^[0-9.]+$/.test(w) ? w : `${phoneticWord(w)}|${w}`));
}

const key = (t: string) => (t.includes("|") ? t.split("|")[0] : t);
const word = (t: string) => (t.includes("|") ? t.split("|")[1] : t);
/** "tatha" (and) and the brand Tata share a phonetic key, so the spelling decides. */
const isJoiner = (t: string) => JOINERS.has(key(t)) && !/^ta+ta+$/.test(word(t));

function splitJoiners(tokens: string[]): string[][] {
  const parts: string[][] = [];
  let cur: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const k = key(tokens[i]);
    const next = tokens[i + 1] ? key(tokens[i + 1]) : "";
    const prev = i > 0 ? key(tokens[i - 1]) : "";
    // "ek aur Kurkure" = one more Kurkure
    if ((k === phoneticWord("ek") || k === "1" || k === phoneticWord("one")) && MORE.has(next)) {
      cur.push("__more__");
      i++;
      continue;
    }
    if (k === phoneticWord("one") && next === phoneticWord("more")) {
      cur.push("__more__");
      i++;
      continue;
    }
    if (isJoiner(tokens[i]) && !(k === phoneticWord("aur") && (prev === "__more__"))) {
      if (cur.length) parts.push(cur);
      cur = [];
      continue;
    }
    cur.push(tokens[i]);
  }
  if (cur.length) parts.push(cur);
  return parts;
}

function lastIndexWhere<T>(arr: T[], pred: (t: T, i: number) => boolean): number {
  for (let i = arr.length - 1; i >= 0; i--) if (pred(arr[i], i)) return i;
  return -1;
}

function isNumberish(k: string): boolean {
  return /^[0-9.]+$/.test(k) || NUMBER_WORDS.has(k) || FRACTIONS.has(k) || MULTIPLIERS.has(k);
}

/** Parse a number expression starting at i: digits, Hindi/English words, sau/hazaar, dedh/dhai/saadhe. */
function parseNumberAt(tokens: string[], i: number): { value: number; next: number } | null {
  let k = key(tokens[i] ?? "");
  let bonus = 0;
  let j = i;
  if (SAADHE.has(k)) {
    bonus = 0.5;
    j++;
    k = key(tokens[j] ?? "");
  }
  let value: number | null = null;
  if (/^[0-9]*\.?[0-9]+$/.test(k)) value = Number(k);
  else if (FRACTIONS.has(k)) value = FRACTIONS.get(k)!;
  else if (NUMBER_WORDS.has(k)) value = NUMBER_WORDS.get(k)!;
  else if (MULTIPLIERS.has(k) && k !== phoneticWord("so")) value = MULTIPLIERS.get(k)!; // bare "sau" = 100
  if (value === null) return null;
  j++;
  // multipliers: "do sau", "dedh sau", "teen hazaar"
  const mk = key(tokens[j] ?? "");
  if (MULTIPLIERS.has(mk) && value < 100) {
    value *= MULTIPLIERS.get(mk)!;
    j++;
    const ak = key(tokens[j] ?? "");
    if (NUMBER_WORDS.has(ak) && NUMBER_WORDS.get(ak)! < 100) {
      value += NUMBER_WORDS.get(ak)!;
      j++;
    }
  }
  return { value: value + bonus, next: j };
}

/** Every number said or written in the text (Hindi/English words or digits), used to check model output. */
export function numbersInText(text: string): number[] {
  const tokens = tokenize(text);
  const out: number[] = [];
  for (let i = 0; i < tokens.length; ) {
    const num = parseNumberAt(tokens, i);
    if (num) out.push(num.value);
    i = num ? num.next : i + 1;
  }
  return out;
}

/** The product words of a phrase, as spoken, without count and unit: "एक packet पनीर" → "पनीर", "और दो" → null. */
export function productWordsIn(text: string): string | null {
  const product = parseClause(tokenize(text)).product;
  if (!product) return null;
  const keep = new Set(product.split(" "));
  const spoken = text.split(/\s+/).filter((w) => normalizeText(w).split(" ").some((n) => keep.has(n)));
  return spoken.join(" ").replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, "") || product;
}

function parseClause(tokens: string[]): Clause {
  const clause: Clause = {
    product: null,
    qtys: [],
    rate: null,
    total: null,
    priceHint: null,
    variantHint: null,
    verbs: { add: false, remove: false, set: false, more: false },
    negated: false,
    correction: false,
  };
  const productWords: string[] = [];
  const pendingVariant: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    const k = key(t);
    if (t === "__more__") {
      clause.verbs.more = true;
      i++;
      continue;
    }
    // ₹ 220 / ₹220
    if (k === "₹") {
      const num = parseNumberAt(tokens, i + 1);
      if (num) {
        i = consumePrice(tokens, num.next, Math.round(num.value * 100), clause);
        continue;
      }
      i++;
      continue;
    }
    // "rs 220"
    if (RUPEE.has(k)) {
      const num = parseNumberAt(tokens, i + 1);
      if (num) {
        i = consumePrice(tokens, num.next, Math.round(num.value * 100), clause);
        continue;
      }
      i++;
      continue;
    }
    const num = parseNumberAt(tokens, i);
    if (num) {
      const after = key(tokens[num.next] ?? "");
      if (RUPEE.has(after)) {
        i = consumePrice(tokens, num.next + 1, Math.round(num.value * 100), clause);
        continue;
      }
      // trailing bare "do" after a quantity is the verb ("aadha kilo dal do")
      if (k === phoneticWord("do") && num.next >= tokens.length && clause.qtys.length > 0) {
        i++;
        continue;
      }
      const unit = UNITS.get(after) ?? null;
      if (unit) {
        let j = num.next + 1;
        // "paav kilo" → 250 g
        if (unit === "paav" && UNITS.get(key(tokens[j] ?? "")) === "kg") j++;
        const wala = WALA.has(key(tokens[j] ?? "")) || (KA.has(key(tokens[j] ?? "")) && isCountUnitToken(UNITS.get(key(tokens[j + 1] ?? ""))));
        if (wala && WALA.has(key(tokens[j] ?? ""))) j++;
        clause.qtys.push({ value: num.value, unit, wala: wala && unit !== "paav" && !isCountUnitToken(unit) });
        i = j;
        continue;
      }
      clause.qtys.push({ value: num.value, unit: null, wala: false });
      i = num.next;
      continue;
    }
    // unit without a number: "half a kilo", "kilo chawal", "bottles" after a count.
    // Single letters ("g" in "Parle G") are product words when no number precedes.
    if (UNITS.has(k) && (word(t).length > 2 || clause.qtys.length > 0)) {
      const unit = UNITS.get(k)!;
      const last = clause.qtys[clause.qtys.length - 1];
      if (last && last.unit === null) last.unit = unit;
      else if (last && isCountUnitToken(unit) && last.unit && !isCountUnitToken(last.unit)) {
        // "500 ml bottle": measure is the pack size, bottle is the count unit
        last.wala = true;
        clause.qtys.push({ value: 1, unit, wala: false });
      } else if (!isCountUnitToken(unit) || unit === "paav") clause.qtys.push({ value: 1, unit, wala: false });
      i++;
      continue;
    }
    if (WALA.has(k)) {
      if (pendingVariant.length) {
        clause.variantHint = pendingVariant.join(" ");
        // variant words belong to the hint, not the product
        for (let n = 0; n < pendingVariant.length; n++) productWords.pop();
        pendingVariant.length = 0;
      }
      i++;
      continue;
    }
    // "kar do", "de do", "hata do", "daal do" — consume verb bigrams
    if (VERB_STEMS_BEFORE_DO.has(k) && key(tokens[i + 1] ?? "") === phoneticWord("do")) {
      const isDal = k === phoneticWord("dal") || k === phoneticWord("daal");
      if (isDal && productWords.length === 0) {
        // "dal do" with nothing else: "dal" is the lentil
        productWords.push(word(t));
        pendingVariant.push(word(t));
        i += 2;
        continue;
      }
      if (REMOVE_VERBS.has(k)) clause.verbs.remove = true;
      else if (k === phoneticWord("kar") || k === phoneticWord("badal")) clause.verbs.set = true;
      else clause.verbs.add = true;
      i += 2;
      continue;
    }
    if (REMOVE_VERBS.has(k)) {
      clause.verbs.remove = true;
      i++;
      continue;
    }
    if (ADD_VERBS.has(k)) {
      clause.verbs.add = true;
      i++;
      continue;
    }
    if (SET_VERBS.has(k)) {
      clause.verbs.set = true;
      i++;
      continue;
    }
    if (FILLERS.has(k) || KA.has(k) || RATE_MARKERS.has(k) || NEGATIONS.has(k) || CORRECTIONS.has(k) || isJoiner(t)) {
      i++;
      continue;
    }
    productWords.push(word(t));
    pendingVariant.push(word(t));
    i++;
  }
  clause.product = productWords.length ? productWords.join(" ") : null;
  return clause;
}

function isCountUnitToken(u: UnitToken | null | undefined): boolean {
  return u === "packet" || u === "bottle" || u === "piece";
}

/** After a price amount: decide rate per unit, line total, or variant price hint. */
function consumePrice(tokens: string[], i: number, paise: number, clause: Clause): number {
  let j = i;
  let k = key(tokens[j] ?? "");
  if (RATE_MARKERS.has(k)) {
    j++;
    k = key(tokens[j] ?? "");
  }
  if (UNITS.has(k)) {
    const unit = UNITS.get(k)!;
    clause.rate = { paise: unit === "paav" ? paise * 4 : paise, unit: unit === "paav" ? "kg" : unit };
    return j + 1;
  }
  if (WALA.has(k)) {
    clause.priceHint = paise;
    return j + 1;
  }
  if (RATE_MARKERS.has(key(tokens[i] ?? ""))) {
    clause.rate = { paise, unit: null };
    return j;
  }
  if (KA.has(k)) {
    clause.total = paise;
    return j + 1;
  }
  clause.total = paise;
  return j;
}

function hasQty(c: Clause) {
  return c.qtys.length > 0;
}
function hasPrice(c: Clause) {
  return c.rate !== null || c.total !== null;
}

function mergeClauses(clauses: Clause[]): Clause[] {
  const out: Clause[] = [];
  for (const c of clauses) {
    const prev = out[out.length - 1];
    // "chawal, aadha kilo" → quantity belongs to the previous product
    if (prev && !c.product && hasQty(c) && prev.product && !hasQty(prev) && !c.correction && !c.negated && !c.verbs.remove) {
      prev.qtys.push(...c.qtys);
      if (c.rate) prev.rate = c.rate;
      if (c.total !== null) prev.total = c.total;
      continue;
    }
    // "aadha kilo dal, sau rupaye kilo" → price belongs to the previous item
    if (prev && !c.product && !hasQty(c) && hasPrice(c) && prev.product) {
      if (c.rate) prev.rate = c.rate;
      if (c.total !== null) prev.total = c.total;
      continue;
    }
    out.push(c);
  }
  return out;
}

function quantityOf(c: Clause): { quantity: number | null; unit: SpokenUnit | null; pack_size: PackSize | null } {
  const packQ = c.qtys.find((q) => q.wala && q.unit && !isCountUnitToken(q.unit) && q.unit !== "paav");
  const measureQ = c.qtys.find((q) => q !== packQ && q.unit && !isCountUnitToken(q.unit));
  const countQ = c.qtys.find((q) => q !== packQ && (q.unit === null || isCountUnitToken(q.unit)));
  let pack_size: PackSize | null = null;
  if (packQ && packQ.unit && packQ.unit !== "paav") {
    const m = measureToBase(packQ.value, packQ.unit as SpokenUnit);
    if (m) pack_size = { value: m.value, unit: m.base };
  }
  if (measureQ && measureQ.unit) {
    if (measureQ.unit === "paav") return { quantity: measureQ.value * 250, unit: "g", pack_size };
    if (countQ && !pack_size) {
      // "do 500 ml Pepsi" → two packs of 500 ml
      const m = measureToBase(measureQ.value, measureQ.unit as SpokenUnit);
      if (m) return { quantity: countQ.value, unit: (countQ.unit as SpokenUnit) ?? "packet", pack_size: { value: m.value, unit: m.base } };
    }
    return { quantity: measureQ.value, unit: measureQ.unit as SpokenUnit, pack_size };
  }
  if (countQ) return { quantity: countQ.value, unit: (countQ.unit as SpokenUnit) ?? null, pack_size };
  return { quantity: null, unit: null, pack_size };
}

function toActions(clauses: Clause[]): OrderAction[] {
  const actions: OrderAction[] = [];
  const pendingAdds: ItemInput[] = [];
  let lastNegated: string | null = null;
  let lastProduct: string | null = null;

  const findPending = (product: string | null) => {
    if (!product) return null;
    const k = product.split(" ").map(phoneticWord).join(" ");
    return [...pendingAdds].reverse().find((p) => p.product_query.split(" ").map(phoneticWord).join(" ") === k) ?? null;
  };

  const pushAdd = (item: ItemInput) => {
    const last = actions[actions.length - 1];
    if (last && last.type === "add_items") last.items.push(item);
    else actions.push({ type: "add_items", items: [item] });
    pendingAdds.push(item);
  };

  for (const c of clauses) {
    const q = quantityOf(c);
    const price = priceOf(c);
    if (c.negated) {
      lastNegated = c.product ?? lastProduct;
      continue;
    }
    if (c.verbs.remove) {
      const target: string | null = c.product ?? lastProduct;
      if (!target) continue;
      const pending = findPending(target);
      if (pending) {
        pendingAdds.splice(pendingAdds.indexOf(pending), 1);
        for (const a of actions) if (a.type === "add_items") a.items = a.items.filter((it) => it !== pending);
      } else actions.push({ type: "remove_item", product_query: target });
      continue;
    }
    if (c.verbs.more) {
      const target: string | null = c.product ?? lastProduct;
      if (!target) continue;
      const pending = findPending(target);
      if (pending && pending.quantity !== null && !pending.unit) pending.quantity += q.quantity ?? 1;
      else
        actions.push({
          type: "update_quantity",
          product_query: target,
          quantity: q.quantity ?? 1,
          unit: q.unit,
          mode: "INCREMENT",
          addIfMissing: true,
          pack_size: q.pack_size,
        });
      lastProduct = target;
      continue;
    }
    if (c.correction || (c.verbs.set && !c.verbs.add)) {
      const target: string | null = c.product ?? lastNegated ?? lastProduct;
      if (!target || q.quantity === null) {
        if (target && c.product && lastNegated && c.product !== lastNegated) {
          // "Maggi nahi, Kurkure" → substitute
          replaceProduct(lastNegated, { product_query: c.product, quantity: null, unit: null, ...price });
        }
        continue;
      }
      if (c.product && lastNegated && phoneticWord(c.product) !== phoneticWord(lastNegated) && c.correction) {
        replaceProduct(lastNegated, { product_query: c.product, quantity: q.quantity, unit: q.unit, pack_size: q.pack_size, ...price });
        lastNegated = null;
        lastProduct = c.product;
        continue;
      }
      const pending = findPending(target);
      if (pending) {
        pending.quantity = q.quantity;
        pending.unit = q.unit;
        if (q.pack_size) pending.pack_size = q.pack_size;
      } else
        actions.push({
          type: "update_quantity",
          product_query: target,
          quantity: q.quantity,
          unit: q.unit,
          mode: "SET",
          addIfMissing: true,
          pack_size: q.pack_size,
        });
      lastNegated = null;
      lastProduct = target;
      continue;
    }
    if (!c.product) {
      if (c.priceHint !== null || c.variantHint || q.pack_size) {
        actions.push({
          type: "resolve_clarification",
          price_hint_paise: c.priceHint,
          variant_hint: c.variantHint,
          pack_size: q.pack_size,
        });
      } else if (q.quantity !== null && lastProduct) {
        // "...actually half a kilo" without the product → last item
        const pending = findPending(lastProduct);
        if (pending) {
          pending.quantity = q.quantity;
          pending.unit = q.unit;
        }
      }
      continue;
    }
    const item: ItemInput = {
      product_query: c.product,
      quantity: q.quantity,
      unit: q.unit,
      pack_size: q.pack_size,
      variant_hint: c.variantHint,
      price_hint_paise: c.priceHint,
      ...price,
    };
    pushAdd(item);
    lastProduct = c.product;
  }
  return actions.filter((a) => a.type !== "add_items" || a.items.length > 0);

  function replaceProduct(oldProduct: string, item: ItemInput) {
    const pending = findPending(oldProduct);
    if (pending) {
      pending.product_query = item.product_query;
      if (item.quantity !== null) {
        pending.quantity = item.quantity;
        pending.unit = item.unit;
      }
      pending.pack_size = item.pack_size ?? pending.pack_size;
      return;
    }
    actions.push({ type: "remove_item", product_query: oldProduct });
    pushAdd(item);
  }
}

function priceOf(c: Clause): Pick<ItemInput, "spoken_rate_paise" | "spoken_price_kind" | "rate_unit"> {
  if (c.rate) return { spoken_rate_paise: c.rate.paise, spoken_price_kind: "UNIT_RATE" as OverrideKind, rate_unit: c.rate.unit };
  if (c.total !== null) return { spoken_rate_paise: c.total, spoken_price_kind: "LINE_TOTAL" as OverrideKind, rate_unit: null };
  return {};
}
