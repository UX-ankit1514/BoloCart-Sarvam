// Turns what the language model PROPOSED into ordinary OrderActions.
//
// The model never sees product ids, prices or permissions. It gets short keys (c1 = a product
// family, L2 = a draft line, A/B = an open choice) and answers with keys. This module maps keys
// back to authorized records and refuses anything the transcript does not support:
//   • a product must be something the speaker said,
//   • a pack size or price must appear in the speech, otherwise the shop is asked which one,
//   • a line or choice must exist in the current draft.
import type { OrderAction, ItemInput } from "./order-actions";
import type { CatalogProduct, OrderLine, PackSize, SpokenUnit } from "./types";
import { matchProduct } from "./catalog-match";
import { asciiDigits } from "./languages";
import { formatPaise } from "./money";
import { levenshtein, normalizeText, phoneticKey, phoneticWord } from "./text";
import { formatQuantity, isMeasureUnit, measureToBase } from "./units";
import { numbersInText, parseTranscript, productWordsIn } from "./voice-parser";

export const PROPOSAL_OPS = ["add", "set_quantity", "add_more", "remove", "choose", "propose_price", "undo", "total"] as const;
export type ProposalOp = (typeof PROPOSAL_OPS)[number];

/** One validated-shape proposal (see interpretationSchema). Still untrusted in meaning. */
export interface Proposal {
  op: ProposalOp;
  said: string | null;
  products: string[];
  line: string | null;
  option: string | null;
  quantity: number | null;
  unit: SpokenUnit | null;
  pack_value: number | null;
  pack_unit: "g" | "ml" | null;
  price_rupees: number | null;
  price_kind: "pack_price" | "rate" | "line_total" | null;
}
export interface Interpretation {
  actions: Proposal[];
  cut_off: boolean;
  cut_off_text: string | null;
}

export type Mode = "order" | "receipt";
const LETTERS = "ABCDEF";
/** Upper bound on catalog families sent to the model (≈25 tokens each). */
export const MAX_FAMILIES = 160;

export interface VoiceContext {
  mode: Mode;
  families: Map<string, CatalogProduct[]>;
  lines: Map<string, OrderLine>;
  /** Text blocks for the prompt. */
  catalogText: string;
  draftText: string;
  questionText: string;
}

export function buildVoiceContext(mode: Mode, items: OrderLine[], catalog: CatalogProduct[], transcript: string): VoiceContext {
  const byName = new Map<string, CatalogProduct[]>();
  for (const p of catalog) if (p.isActive) byName.set(p.name, [...(byName.get(p.name) ?? []), p]);
  let groups = [...byName.values()];
  if (groups.length > MAX_FAMILIES) {
    // Large catalogs: products in the draft or resembling the transcript first, then the rest up to the cap.
    const heard = new Set(phoneticKey(transcript).split(" ").filter((t) => t.length > 2));
    const inDraft = new Set(items.map((l) => l.productName));
    const score = (g: CatalogProduct[]) =>
      (inDraft.has(g[0].name) ? 2 : 0) + ([g[0].name, ...g[0].aliases].some((n) => phoneticKey(n).split(" ").some((t) => heard.has(t))) ? 1 : 0);
    groups = groups.map((g) => ({ g, s: score(g) })).sort((a, b) => b.s - a.s).slice(0, MAX_FAMILIES).map((x) => x.g);
  }
  const families = new Map(groups.map((g, i) => [`c${i + 1}`, g]));
  const catalogText = [...families].map(([key, g]) => {
    const aliases = [...new Set(g.flatMap((p) => p.aliases))].filter((a) => a.toLowerCase() !== g[0].name.toLowerCase()).slice(0, 6);
    const sizes = g.map((p) => p.variant).filter(Boolean);
    const sold = g[0].baseUnit === "unit" ? `packed, count in ${g[0].sellUnit}s${sizes.length ? `, sizes: ${sizes.join(" / ")}` : ""}` : g[0].baseUnit === "g" ? "loose, by weight" : "loose, by volume";
    return `${key} | ${g[0].name}${aliases.length ? ` (${aliases.join(", ")})` : ""} | ${sold}`;
  }).join("\n");

  const lines = new Map(items.map((l, i) => [`L${i + 1}`, l]));
  const draft: string[] = [];
  const questions: string[] = [];
  for (const [key, l] of lines) {
    const label = l.productName ? `${l.productName}${l.variant ? ` ${l.variant}` : ""}` : `"${l.query}"`;
    if (!l.unresolved) draft.push(`${key} | ${label} | ${formatQuantity(l.quantityBaseUnits, l.baseUnit, l.sellUnit)}`);
    else {
      const said = l.spokenQuantity ? `${l.spokenQuantity} ${l.spokenUnit ?? ""}`.trim() : "quantity not known";
      draft.push(`${key} | ${label} | ${said} | UNFINISHED`);
      if (l.unresolved.candidates.length) {
        questions.push(`${key}: which one? ${l.unresolved.candidates.slice(0, 6).map((c, i) => `${LETTERS[i]} = ${c.name ? `${c.name} ${c.variant ?? ""}`.trim() : c.label.split(" · ")[0]}${mode === "order" ? `, ${formatPaise(c.sellingPricePaise)}` : ""}`).join("; ")}`);
      } else if (l.unresolved.reason !== "UNKNOWN_PRODUCT") questions.push(`${key}: how much?`);
    }
  }
  return { mode, families, lines, catalogText, draftText: draft.join("\n") || "(empty)", questionText: questions.join("\n") || "(none)" };
}

export interface Withheld {
  text: string;
  reason: "cut_off" | "not_heard";
}
export interface PlannedActions {
  actions: OrderAction[];
  withheld: Withheld[];
  askedTotal: boolean;
}

/** Hindi/English phrases can be stripped to the product; other scripts are kept as the model quoted them. */
const readable = (s: string) => !/[^\u0000-\u024f\u0900-\u097f\u2000-\u206f\u20a0-\u20cf]/.test(s);
const productWords = (said: string | null): string | null => (said && readable(said) ? productWordsIn(said) : said);

/**
 * "One more" in the 11 languages. Seen live: "Maggi 1 packet kar do" (make it one) came back as "add one
 * more" in five languages. An increase therefore needs a word that says so; otherwise the number is the
 * new quantity. Either way the change is shown as "2 → 1" with Undo.
 */
const MORE = /\b(more|another|extra|aur|plus|add|zyada|jyada)\b|और|ज़्यादा|ज्यादा|बढ़ा|आणखी|अजून|वाढव|আর|বাড়া|વધુ|વધાર|હજી|હજુ|બીજ|ઉમેર|ಇನ್ನ|ಮತ್ತ|ಹೆಚ್ಚ|ಸೇರಿಸ|കൂടി|കൂടെ|ഇനി|മറ്റൊ|ചേർ|ଆଉ|ଅଧିକ|ବଢ଼ା|ਹੋਰ|ਵਧਾ|இன்ன|கூட|மேலும்|அதிக|சேர்|சேரு|ఇంక|ఇంకో|మరో|మరి|ఎక్కువ|కలప/i;

const flat = (s: string) => asciiDigits(s).toLowerCase().replace(/[\s\p{P}\p{S}\u200b-\u200d]+/gu, "");

/** True when the words the model quotes really are in the transcript (any script). */
export function isGrounded(said: string | null, transcript: string): boolean {
  if (!said) return false;
  const needle = flat(said);
  if (!needle) return false;
  if (flat(transcript).includes(needle)) return true;
  // Same words, different spelling or script pair (मैगी / Maggi): compare by sound where we can.
  const heard = phoneticKey(transcript).split(" ").filter(Boolean);
  const words = phoneticKey(said).split(" ").filter(Boolean);
  // One letter of drift is normal between scripts (magi / maigi); short words must match exactly.
  const sounds = (w: string) => heard.some((h) => h === w || (w.length >= 4 && h.length >= 4 && levenshtein(h, w) <= 1));
  return words.length > 0 && words.filter(sounds).length / words.length >= 0.6;
}

export function planActions(input: Interpretation, ctx: VoiceContext, catalog: CatalogProduct[], transcript: string, clipped = false): PlannedActions {
  const withheld: Withheld[] = [];
  const proposals = input.actions.slice(0, 20);

  // Never apply an item the recording cut in half. A hard stop (time limit, interruption) makes the
  // last item unreliable even when the model thinks it is complete.
  const last = proposals[proposals.length - 1];
  const endsWithItem = last && (last.op === "add" || last.op === "add_more" || last.op === "set_quantity");
  if (clipped && endsWithItem) {
    proposals.pop();
    withheld.push({ text: input.cut_off_text || last.said || "", reason: "cut_off" });
  } else if (input.cut_off || clipped) {
    if (endsWithItem && last.said && input.cut_off_text && flat(input.cut_off_text).includes(flat(last.said))) proposals.pop();
    withheld.push({ text: input.cut_off_text ?? "", reason: "cut_off" });
  }

  // The "do" of "de do / kar do" is a verb, not the number two.
  const numbers = numbersInText(asciiDigits(transcript).replace(/(^|\s)(दे|कर|डाल|लगा|जोड़|जोड़|हटा|लिख|रख|de|kar|dal|daal|laga|jod|hata|likh|rakh)\s+(दो|do)(?=[\s।.,!?]|$)/gi, "$1"));
  const heardNumber = (...values: number[]) => values.some((v) => numbers.some((n) => Math.abs(n - v) < 0.0001));
  const packOf = (p: Proposal): PackSize | null => {
    // No grocery pack is under 5 g/ml: "एक Tata Salt" once came back as a 1 g pack.
    if (!p.pack_value || p.pack_value < 5 || !p.pack_unit) return null;
    // "70 gram", "half litre" (0.5 → 500 ml), "aadha litre"
    return heardNumber(p.pack_value, p.pack_value / 1000) ? { value: p.pack_value, unit: p.pack_unit } : null;
  };
  const paise = (p: Proposal) => (p.price_rupees && heardNumber(p.price_rupees) ? Math.round(p.price_rupees * 100) : null);
  /** The proposed line, unless the words name a different product that this shop clearly sells. */
  const lineFor = (p: Proposal, words: string | null) => {
    const line = p.line ? ctx.lines.get(p.line) ?? null : null;
    if (!line?.productName || !words || !readable(words)) return line;
    const own = matchProduct(words, catalog);
    if (own.kind === "none" || own.tier === "tokens" || own.tier === "fuzzy") return line;
    const names = new Set((own.kind === "resolved" ? [own.product] : own.candidates).map((c) => c.name));
    if (names.has(line.productName)) return line;
    return [...ctx.lines.values()].find((l) => l.productName && names.has(l.productName)) ?? null;
  };
  // "थोड़ा चावल" has no amount in it: any number the model returns for it is invented.
  const noAmountSaid = readable(transcript) && !numbers.length && !/(?:^|\s)(kilo|kg|किलो|paav|पाव|litre|liter|लीटर|dozen|दर्जन|quarter|half)(?=\s|$)/i.test(transcript);

  // Quantities the rule-based parser reads for itself ("ढाई किलो"): used only where the model left a gap.
  const parsedItems = readable(transcript) ? parseTranscript(transcript).actions.flatMap((a) => (a.type === "add_items" ? a.items : [])) : [];
  const parsedAmount = (candidates: CatalogProduct[]) => {
    const hits = parsedItems.filter((i) => {
      const m = matchProduct(i.product_query, catalog);
      const names = new Set((m.kind === "resolved" ? [m.product] : m.kind === "ambiguous" ? m.candidates : []).map((c) => c.name));
      return i.quantity && candidates.some((c) => names.has(c.name));
    });
    return hits.length === 1 ? hits[0] : null;
  };

  const actions: OrderAction[] = [];
  let askedTotal = false;
  const pushItem = (item: ItemInput) => {
    const prev = actions[actions.length - 1];
    if (prev?.type === "add_items") prev.items.push(item);
    else actions.push({ type: "add_items", items: [item] });
  };

  for (const p of proposals) {
    const words = productWords(p.said);
    let line = lineFor(p, words);
    if (!line && p.op === "add_more") {
      // "One more Maggi" with a single Maggi on the list can only mean that one.
      const names = new Set(candidatesFor(p, ctx, catalog).map((c) => c.name));
      const same = [...ctx.lines.values()].filter((l) => l.productName && names.has(l.productName) && (!packOf(p) || l.variant === null || catalog.find((c) => c.productId === l.productId)?.packSize?.value === p.pack_value));
      if (same.length === 1) line = same[0];
    }
    let quantity = p.quantity && p.quantity > 0 && !noAmountSaid ? p.quantity : null;
    let unit = quantity ? p.unit : null;
    const needsProduct = p.op === "add" || ((p.op === "add_more" || p.op === "set_quantity" || p.op === "remove") && !line);
    if (needsProduct && !words) {
      // "…और दो": a count with no product is an unfinished item, not a line.
      if (p === proposals.at(-1) && p.said) withheld.push({ text: p.said, reason: "cut_off" });
      continue;
    }
    switch (p.op) {
      case "undo":
        actions.push({ type: "undo" });
        break;
      case "total":
        askedTotal = true;
        break;
      case "add": {
        const candidates = candidatesFor(p, ctx, catalog);
        const names = candidates.flatMap((c) => [c.name, ...c.aliases]);
        if (!isGrounded(p.said, transcript) && !names.some((n) => isGrounded(n, transcript))) {
          withheld.push({ text: candidates[0]?.name ?? p.said ?? "", reason: "not_heard" });
          break;
        }
        if (!quantity) {
          const own = parsedAmount(candidates);
          if (own) [quantity, unit] = [own.quantity, own.unit];
        }
        const price = ctx.mode === "order" ? paise(p) : null;
        const spokenPrice = price && (p.price_kind === "rate" || p.price_kind === "line_total") ? price : null;
        pushItem({
          product_query: (words || candidates[0]?.name || "").slice(0, 80),
          quantity,
          unit,
          pack_size: packOf(p),
          price_hint_paise: p.price_kind === "pack_price" ? paise(p) : null,
          spoken_rate_paise: spokenPrice,
          spoken_price_kind: spokenPrice ? (p.price_kind === "rate" ? "UNIT_RATE" : "LINE_TOTAL") : null,
          rate_unit: spokenPrice && p.price_kind === "rate" && p.unit && isMeasureUnit(p.unit) ? (measureToBase(1, p.unit)!.base === "g" ? "kg" : "l") : null,
          candidate_ids: candidates.length ? candidates.slice(0, 12).map((c) => c.productId) : null,
        });
        break;
      }
      case "set_quantity":
      case "add_more":
        if (p.op === "add_more" && !quantity && MORE.test(transcript)) quantity = 1; // "एक और" without a number
        if (!quantity) break;
        if (line) actions.push({ type: "update_quantity", lineId: line.lineId, quantity, unit, mode: p.op === "add_more" && MORE.test(transcript) ? "INCREMENT" : "SET" });
        else if (words && isGrounded(p.said, transcript)) {
          if (p.op === "add_more") pushItem({ product_query: words.slice(0, 80), quantity, unit, candidate_ids: candidatesFor(p, ctx, catalog).slice(0, 12).map((c) => c.productId) });
          else actions.push({ type: "update_quantity", product_query: words.slice(0, 80), quantity, unit, mode: "SET" });
        }
        break;
      case "remove":
        if (line) actions.push({ type: "remove_item", lineId: line.lineId });
        else if (words && isGrounded(p.said, transcript)) actions.push({ type: "remove_item", product_query: words.slice(0, 80) });
        break;
      case "choose": {
        // Answer to an open question, or a switch to another pack of the same product.
        const target = line ?? [...ctx.lines.values()].find((l) => l.unresolved?.candidates.length) ?? null;
        if (!target) break;
        // Some answers carry the count along: "the ₹20 one, just one".
        const recount = () => {
          if (quantity && heardNumber(quantity) && quantity !== p.pack_value && quantity !== p.price_rupees) actions.push({ type: "update_quantity", lineId: target.lineId, quantity, unit, mode: "SET" });
        };
        const option = p.option ? target.unresolved?.candidates[LETTERS.indexOf(p.option.toUpperCase())] : undefined;
        if (option) {
          actions.push({ type: "resolve_clarification", lineId: target.lineId, productId: option.productId });
          recount();
          break;
        }
        const pack = packOf(p);
        const price = paise(p);
        const pool = target.unresolved ? target.unresolved.candidates.map((c) => c.productId) : catalog.filter((c) => c.isActive && c.name === target.productName).map((c) => c.productId);
        const hits = catalog.filter((c) => pool.includes(c.productId) && (!pack || (c.packSize?.unit === pack.unit && c.packSize.value === pack.value)) && (!price || c.sellingPricePaise === price));
        if ((pack || price) && hits.length === 1 && hits[0].productId !== target.productId) actions.push({ type: "resolve_clarification", lineId: target.lineId, productId: hits[0].productId });
        else if (target.unresolved) break;
        recount();
        break;
      }
      case "propose_price": {
        const amount = ctx.mode === "order" ? paise(p) : null;
        if (line && amount) actions.push({ type: "propose_rate", lineId: line.lineId, rate_paise: amount, kind: p.price_kind === "line_total" ? "LINE_TOTAL" : "UNIT_RATE", rate_unit: p.unit });
        break;
      }
    }
  }
  return { actions, withheld, askedTotal };
}

/**
 * Which products could the speaker mean? The shop's own aliases beat the model ("dal" is whatever
 * this shop calls dal), and a generic word that fits several products ("chips") stays ambiguous.
 */
function candidatesFor(p: Proposal, ctx: VoiceContext, catalog: CatalogProduct[]): CatalogProduct[] {
  const proposed = p.products.flatMap((key) => ctx.families.get(key) ?? []);
  const words = productWords(p.said);
  if (words && normalizeText(words)) {
    const own = matchProduct(words, catalog);
    if (own.kind !== "none") {
      const hits = own.kind === "resolved" ? [own.product] : own.candidates;
      if (own.tier === "exact" || own.tier === "alias" || own.tier === "normalized") {
        // Bring back sibling packs so a size can still be asked for.
        return dedupe(hits.flatMap((h) => catalog.filter((c) => c.isActive && c.name === h.name)));
      }
      if (!proposed.length) return hits;
    }
  }
  return dedupe(proposed);
}
const dedupe = (list: CatalogProduct[]) => [...new Map(list.map((c) => [c.productId, c])).values()];

/** Up to 50 brand and staple names that bias Saaras towards this shop's shelf. */
export function catalogKeyterms(catalog: CatalogProduct[], items: OrderLine[]): string[] {
  const active = catalog.filter((p) => p.isActive);
  const inDraft = new Set(items.map((l) => l.productName).filter(Boolean));
  const ranked = [...active].sort((a, b) => Number(inDraft.has(b.name)) - Number(inDraft.has(a.name)) || Number(b.baseUnit === "unit") - Number(a.baseUnit === "unit"));
  const terms = new Map<string, string>();
  const add = (t: string) => {
    const term = t.trim().slice(0, 64);
    if (term.length > 1 && !terms.has(term.toLowerCase()) && terms.size < 50) terms.set(term.toLowerCase(), term);
  };
  ranked.forEach((p) => add(p.name));
  ranked.forEach((p) => p.aliases.filter((a) => phoneticWord(a) !== phoneticWord(p.name)).slice(0, 2).forEach(add));
  return [...terms.values()];
}
