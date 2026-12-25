// Product matching in the PRD FR-VOICE-05 order:
// exact name → alias → normalized spelling → variant/pack-size → candidates → clarification.
// It never invents a product: anything not in the active catalog is unresolved.
import { levenshtein, normalizeText, phoneticKey, phoneticWord } from "./text";
import { packSizeEquals, SELL_UNIT_LABEL } from "./units";
import type { Candidate, CatalogProduct, PackSize } from "./types";
import { formatPaise } from "./money";

export interface MatchHints {
  packSize?: PackSize | null;
  pricePaise?: number | null;
  variantText?: string | null;
}

export type MatchResult =
  | { kind: "resolved"; product: CatalogProduct; tier: MatchTier }
  | { kind: "ambiguous"; candidates: CatalogProduct[]; tier: MatchTier; hintMismatch: boolean }
  | { kind: "none"; suggestions: CatalogProduct[] };

export type MatchTier = "exact" | "alias" | "normalized" | "tokens" | "fuzzy";

interface Indexed {
  product: CatalogProduct;
  names: string[]; // normalized
  aliases: string[]; // normalized
  keys: string[]; // phonetic keys of names + aliases
  tokens: Set<string>; // phonetic tokens of name, variant, aliases
}

const indexCache = new WeakMap<CatalogProduct[], Indexed[]>();

function index(catalog: CatalogProduct[]): Indexed[] {
  const cached = indexCache.get(catalog);
  if (cached) return cached;
  const built = catalog
    .filter((p) => p.isActive)
    .map((product) => {
      const names = [product.name, product.variant ? `${product.name} ${product.variant}` : null]
        .filter((s): s is string => Boolean(s))
        .map(normalizeText);
      const aliases = product.aliases.map(normalizeText).filter(Boolean);
      const keys = [...names, ...aliases].map((s) => phoneticKey(s));
      const tokens = new Set<string>();
      for (const source of [product.name, product.variant ?? "", ...product.aliases]) {
        for (const t of normalizeText(source).split(" ")) if (t) tokens.add(phoneticWord(t));
      }
      return { product, names, aliases, keys, tokens };
    });
  indexCache.set(catalog, built);
  return built;
}

export function matchProduct(query: string, catalog: CatalogProduct[], hints: MatchHints = {}): MatchResult {
  const q = normalizeText(query);
  const qKey = phoneticKey(query);
  if (!q || !qKey) return { kind: "none", suggestions: [] };
  const items = index(catalog);

  const tiers: Array<[MatchTier, (i: Indexed) => boolean]> = [
    ["exact", (i) => i.names.includes(q)],
    ["alias", (i) => i.aliases.includes(q)],
    ["normalized", (i) => i.keys.includes(qKey)],
    [
      "tokens",
      (i) => {
        const qTokens = qKey.split(" ").filter(Boolean);
        return qTokens.length > 0 && qTokens.every((t) => i.tokens.has(t));
      },
    ],
  ];

  for (const [tier, test] of tiers) {
    const hits = items.filter(test).map((i) => i.product);
    if (hits.length) return narrow(hits, tier, hints);
  }

  // Fuzzy: smallest edit distance against whole keys or individual tokens.
  const scored = items
    .map((i) => {
      let best = Infinity;
      for (const key of i.keys) best = Math.min(best, levenshtein(qKey, key));
      if (!qKey.includes(" ")) for (const t of i.tokens) best = Math.min(best, levenshtein(qKey, t));
      return { product: i.product, distance: best };
    })
    .filter((s) => s.distance <= fuzzyThreshold(qKey))
    .sort((a, b) => a.distance - b.distance);
  if (scored.length) {
    const best = scored[0].distance;
    const hits = scored.filter((s) => s.distance === best).map((s) => s.product);
    return narrow(hits, "fuzzy", hints);
  }
  return { kind: "none", suggestions: [] };
}

function fuzzyThreshold(key: string): number {
  const len = key.replace(/\s/g, "").length;
  if (len <= 3) return 0;
  if (len <= 5) return 1;
  if (len <= 9) return 2;
  return 3;
}

/** Narrow an already chosen product family by spoken size, price or variant words. */
export function narrowCandidates(pool: CatalogProduct[], hints: MatchHints = {}): Exclude<MatchResult, { kind: "none" }> {
  return narrow(pool, "exact", hints);
}

function narrow(hits: CatalogProduct[], tier: MatchTier, hints: MatchHints): Exclude<MatchResult, { kind: "none" }> {
  let set = hits;
  let hintMismatch = false;
  const apply = (filter: (p: CatalogProduct) => boolean) => {
    const next = set.filter(filter);
    if (next.length) set = next;
    else hintMismatch = true;
  };
  if (hints.packSize) {
    const ps = hints.packSize;
    // A pack-size hint only narrows packaged variants; loose goods ignore it.
    if (set.some((p) => p.baseUnit === "unit")) apply((p) => Boolean(p.packSize && packSizeEquals(p.packSize, ps)));
  }
  if (hints.pricePaise) {
    const price = hints.pricePaise;
    apply((p) => p.sellingPricePaise === price);
  }
  if (hints.variantText) {
    const vTokens = phoneticKey(hints.variantText).split(" ").filter(Boolean);
    if (vTokens.length) {
      apply((p) => {
        const tokens = new Set(phoneticKey(`${p.variant ?? ""} ${p.name}`).split(" "));
        return vTokens.every((t) => tokens.has(t));
      });
    }
  }
  if (set.length === 1 && !(hintMismatch && hits.length > 1)) {
    return { kind: "resolved", product: set[0], tier };
  }
  return { kind: "ambiguous", candidates: set, tier, hintMismatch };
}

export function productLabel(p: Pick<CatalogProduct, "name" | "variant">): string {
  return p.variant ? `${p.name} ${p.variant}` : p.name;
}

export function toCandidate(p: CatalogProduct): Candidate {
  return {
    productId: p.productId,
    name: p.name,
    variant: p.variant,
    label: `${productLabel(p)} · ${formatPaise(p.sellingPricePaise)}/${SELL_UNIT_LABEL[p.sellUnit]}`,
    sellingPricePaise: p.sellingPricePaise,
    sellUnit: p.sellUnit,
  };
}

/** Free-text product search for the manual picker. */
export function searchCatalog(query: string, catalog: CatalogProduct[], limit = 12): CatalogProduct[] {
  const active = catalog.filter((p) => p.isActive);
  const q = phoneticKey(query);
  if (!q) return active.slice(0, limit);
  const scored = index(catalog).map((i) => {
    const hay = [...i.keys, ...i.tokens].join(" ");
    let score = 99;
    if (i.keys.some((k) => k.startsWith(q))) score = 0;
    else if (hay.includes(q)) score = 1;
    else {
      const qTokens = q.split(" ");
      if (qTokens.every((t) => [...i.tokens].some((tok) => tok.startsWith(t)))) score = 2;
      else {
        const d = Math.min(...[...i.tokens].map((t) => levenshtein(q, t)));
        if (d <= fuzzyThreshold(q)) score = 3 + d;
      }
    }
    return { product: i.product, score };
  });
  return scored
    .filter((s) => s.score < 99)
    .sort((a, b) => a.score - b.score || a.product.name.localeCompare(b.product.name))
    .slice(0, limit)
    .map((s) => s.product);
}
