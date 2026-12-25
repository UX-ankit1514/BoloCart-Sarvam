// The single draft-editing engine. Manual edits, the typed-command parser and
// interpreted Sarvam voice turns all produce OrderActions that run through applyOrderActions().
// Inputs are untrusted: products are resolved against the catalog, quantities
// are normalized and bounded, and spoken prices become proposals, never prices.
import { matchProduct, narrowCandidates, productLabel, toCandidate, type MatchHints } from "./catalog-match";
import { estimateDraftTotal, lineAmountPaise } from "./pricing";
import { formatPaise } from "./money";
import { phoneticKey } from "./text";
import {
  formatQuantity,
  isMeasureUnit,
  isUnusualQuantity,
  MAX_QUANTITY,
  measureToBase,
  normalizeQuantity,
} from "./units";
import type {
  Actor,
  BaseUnit,
  CatalogProduct,
  DraftState,
  OrderLine,
  OverrideKind,
  PackSize,
  PriceOverride,
  SellUnit,
  SpokenUnit,
  UnresolvedReason,
} from "./types";

export interface ItemInput {
  product_query: string;
  quantity: number | null;
  unit: SpokenUnit | null;
  pack_size?: PackSize | null;
  variant_hint?: string | null;
  price_hint_paise?: number | null;
  spoken_rate_paise?: number | null;
  spoken_price_kind?: OverrideKind | null;
  rate_unit?: SpokenUnit | null;
  /** Narrows matching to these catalog products (still looked up in the authorized catalog). */
  candidate_ids?: string[] | null;
}

export type OrderAction =
  | { type: "add_items"; items: ItemInput[] }
  | { type: "add_product"; productId: string; quantity: number; unit: SpokenUnit | null }
  | {
      type: "update_quantity";
      lineId?: string | null;
      product_query?: string | null;
      quantity: number;
      unit: SpokenUnit | null;
      mode: "SET" | "INCREMENT";
      addIfMissing?: boolean;
      pack_size?: PackSize | null;
    }
  | { type: "remove_item"; lineId?: string | null; product_query?: string | null }
  | {
      type: "resolve_clarification";
      lineId?: string | null;
      productId?: string | null;
      product_query?: string | null;
      variant_hint?: string | null;
      price_hint_paise?: number | null;
      pack_size?: PackSize | null;
    }
  | {
      type: "propose_rate";
      lineId?: string | null;
      product_query?: string | null;
      rate_paise: number;
      kind: OverrideKind;
      rate_unit?: SpokenUnit | null;
    }
  | { type: "undo" }
  | { type: "get_summary" }
  | { type: "approve_override"; lineId: string }
  | { type: "reject_override"; lineId: string }
  | { type: "set_rate"; lineId: string; rate_paise: number }
  | { type: "ack_unusual_quantity"; lineId: string };

export const OWNER_REVIEW_ACTIONS = new Set(["approve_override", "reject_override", "set_rate"]);

export interface UnresolvedItemReport {
  lineId: string;
  product_query: string;
  reason: UnresolvedReason;
  options: string[];
}

export type LineChangeKind = "added" | "resolved" | "updated" | "removed" | "price";

/** What one batch did to one line, computed from the before/after state (never from model output). */
export interface LineChange {
  lineId: string;
  kind: LineChangeKind;
  productId: string | null;
  name: string;
  variant: string | null;
  baseUnit: BaseUnit | null;
  sellUnit: SellUnit | null;
  fromBaseUnits: number | null;
  toBaseUnits: number | null;
}

export interface ActionBatchResult {
  status: "success" | "partial_success" | "needs_clarification" | "no_change" | "error";
  applied_items: number;
  messages: string[];
  unresolved_items: UnresolvedItemReport[];
  errors: { code: string; message: string }[];
  changes: LineChange[];
  undone: boolean;
  previous_total_paise: number;
  current_total_paise: number;
  item_count: number;
}

export interface ApplyContext {
  catalog: CatalogProduct[];
  actor: Actor;
  actionId: string;
  /** True when owner review actions are allowed (order is PENDING_REVIEW). */
  reviewAllowed: boolean;
  historyLimit?: number;
  /** "receipt" = incoming stock: no prices, no unusual-quantity flags. */
  mode?: "order" | "receipt";
  /** Interpreted speech can only propose a price: even the owner's own draft waits for an explicit approval. */
  pricesNeedApproval?: boolean;
}

export interface ApplyOutcome {
  state: DraftState;
  result: ActionBatchResult;
  changed: boolean;
}

export class ActionError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const MAX_LINES = 60;

export function applyOrderActions(input: DraftState, actions: OrderAction[], ctx: ApplyContext): ApplyOutcome {
  const original = input.items;
  let items: OrderLine[] = structuredClone(input.items);
  let history = structuredClone(input.history);
  const messages: string[] = [];
  const errors: { code: string; message: string }[] = [];
  let applied = 0;
  let lineSeq = 0;
  let undone = false;
  const touched = new Set<string>();
  /** Pending lines that were folded into an existing line: reported as an update, not a removal. */
  const merged = new Set<string>();

  const productById = new Map(ctx.catalog.map((p) => [p.productId, p]));
  const nextLineId = () => `${ctx.actionId}-${lineSeq++}`;

  const lineProduct = (line: OrderLine) => (line.productId ? productById.get(line.productId) ?? null : null);

  const findTargets = (lineId?: string | null, query?: string | null): OrderLine[] => {
    if (lineId) return items.filter((l) => l.lineId === lineId);
    if (!query) return [];
    const match = matchProduct(query, ctx.catalog);
    const ids = new Set<string>();
    if (match.kind === "resolved") ids.add(match.product.productId);
    if (match.kind === "ambiguous") match.candidates.forEach((c) => ids.add(c.productId));
    const qKey = phoneticKey(query);
    return items.filter(
      (l) =>
        (l.productId && ids.has(l.productId)) ||
        (!l.productId && (phoneticKey(l.query) === qKey || phoneticKey(l.query).includes(qKey))),
    );
  };

  const singleTarget = (lineId: string | null | undefined, query: string | null | undefined, verb: string): OrderLine | null => {
    const targets = findTargets(lineId, query);
    if (targets.length === 1) return targets[0];
    if (targets.length > 1) {
      errors.push({
        code: "AMBIGUOUS_TARGET",
        message: `Which ${query ?? "item"} should I ${verb}? ${targets.map(describeLine).join(" or ")}`,
      });
    }
    return null;
  };

  for (const action of actions) {
    try {
      if (OWNER_REVIEW_ACTIONS.has(action.type) && (ctx.actor.role !== "OWNER" || !ctx.reviewAllowed)) {
        throw new ActionError("FORBIDDEN", "Only the owner can do this during review");
      }
      switch (action.type) {
        case "get_summary":
          break;

        case "undo": {
          const last = history.pop();
          if (!last) {
            messages.push("Nothing to undo");
            break;
          }
          items = last.items;
          undone = true;
          applied++;
          messages.push("Undid the last change");
          break;
        }

        case "add_items": {
          for (const item of action.items) {
            const handled = tryResolvePending(item);
            if (handled) continue;
            addItem(item);
          }
          break;
        }

        case "add_product": {
          const product = productById.get(action.productId);
          if (!product || !product.isActive) throw new ActionError("UNKNOWN_PRODUCT", "That product is not in the catalog");
          addResolved(product, product.name, action.quantity, action.unit, null, null);
          break;
        }

        case "update_quantity": {
          const target = singleTarget(action.lineId, action.product_query, "change");
          if (!target) {
            const ambiguous = errors.some((e) => e.code === "AMBIGUOUS_TARGET");
            if (!ambiguous && action.addIfMissing && action.product_query) {
              addItem({
                product_query: action.product_query,
                quantity: action.quantity,
                unit: action.unit,
                pack_size: action.pack_size ?? null,
              });
            } else if (!ambiguous) {
              errors.push({ code: "NOT_IN_ORDER", message: `${action.product_query ?? "That item"} is not in this order` });
            }
            break;
          }
          setQuantity(target, action.quantity, action.unit, action.mode);
          break;
        }

        case "remove_item": {
          const target = singleTarget(action.lineId, action.product_query, "remove");
          if (!target) {
            if (!errors.some((e) => e.code === "AMBIGUOUS_TARGET")) {
              errors.push({ code: "NOT_IN_ORDER", message: `${action.product_query ?? "That item"} is not in this order` });
            }
            break;
          }
          items = items.filter((l) => l.lineId !== target.lineId);
          applied++;
          messages.push(`Removed ${describeLine(target)}`);
          break;
        }

        case "resolve_clarification": {
          const pending = action.lineId
            ? items.find((l) => l.lineId === action.lineId)
            : [...items].reverse().find((l) => l.unresolved && l.unresolved.candidates.length > 0);
          if (!pending) {
            errors.push({ code: "NOTHING_TO_CLARIFY", message: "There is no item waiting for clarification" });
            break;
          }
          resolveLine(pending, action);
          break;
        }

        case "propose_rate": {
          const target = singleTarget(action.lineId, action.product_query, "price");
          if (!target) {
            if (!errors.some((e) => e.code === "AMBIGUOUS_TARGET")) {
              errors.push({ code: "NOT_IN_ORDER", message: "Add the item before proposing a price" });
            }
            break;
          }
          proposeRate(target, action.rate_paise, action.kind, action.rate_unit ?? null);
          break;
        }

        case "approve_override":
        case "reject_override": {
          const line = items.find((l) => l.lineId === action.lineId);
          if (!line?.override) throw new ActionError("NOT_FOUND", "No proposed price on this line");
          line.override = {
            ...line.override,
            status: action.type === "approve_override" ? "APPROVED" : "REJECTED",
            decidedBy: ctx.actor.uid,
            lineRev: line.lineRev,
          };
          touched.add(line.lineId);
          applied++;
          messages.push(
            action.type === "approve_override"
              ? `Approved ${formatPaise(line.override.proposedRatePaise)} for ${describeLine(line)}`
              : `Using catalog price for ${describeLine(line)}`,
          );
          break;
        }

        case "set_rate": {
          const line = items.find((l) => l.lineId === action.lineId);
          if (!line || !line.productId || line.catalogRatePaise === null) throw new ActionError("NOT_FOUND", "Line not found");
          assertRate(action.rate_paise);
          if (action.rate_paise === line.catalogRatePaise) {
            line.override = null;
          } else {
            line.override = {
              proposedRatePaise: action.rate_paise,
              kind: "UNIT_RATE",
              spokenAmountPaise: null,
              status: "APPROVED",
              proposedBy: ctx.actor.uid,
              decidedBy: ctx.actor.uid,
              lineRev: line.lineRev,
            };
          }
          touched.add(line.lineId);
          applied++;
          messages.push(`Rate set for ${describeLine(line)}`);
          break;
        }

        case "ack_unusual_quantity": {
          const line = items.find((l) => l.lineId === action.lineId);
          if (!line?.unusualQuantity) throw new ActionError("NOT_FOUND", "Nothing to confirm on this line");
          line.unusualQuantity = { acknowledged: true };
          touched.add(line.lineId);
          applied++;
          messages.push(`Confirmed ${describeLine(line)}`);
          break;
        }
      }
    } catch (err) {
      if (err instanceof ActionError) errors.push({ code: err.code, message: err.message });
      else throw err;
    }
  }

  if (items.length > MAX_LINES) {
    throw new ActionError("TOO_MANY_LINES", `An order can have at most ${MAX_LINES} lines`);
  }

  const changed = JSON.stringify(items) !== JSON.stringify(original);
  if (changed && !undone) {
    history.push({ actionId: ctx.actionId, items: structuredClone(original) });
    const limit = ctx.historyLimit ?? 10;
    if (history.length > limit) history = history.slice(history.length - limit);
  }

  const unresolved = items
    .filter((l) => l.unresolved)
    .map((l) => ({
      lineId: l.lineId,
      product_query: l.query,
      reason: l.unresolved!.reason,
      options: l.unresolved!.candidates.map((c) => c.label),
    }));
  const total = estimateDraftTotal(items);
  const changes = diffLines(original, items, merged);
  const status: ActionBatchResult["status"] = errors.length
    ? applied > 0
      ? "partial_success"
      : unresolved.length
        ? "needs_clarification"
        : "error"
    : unresolved.length
      ? applied > 0
        ? "partial_success"
        : "needs_clarification"
      : applied > 0
        ? "success"
        : "no_change";

  const result: ActionBatchResult = {
    status,
    applied_items: applied,
    messages,
    unresolved_items: unresolved,
    errors,
    changes,
    undone,
    previous_total_paise: estimateDraftTotal(original),
    current_total_paise: total,
    item_count: items.length,
  };
  return { state: { items, history }, result, changed };

  // ── helpers (closures over items/messages) ──────────────────────────────

  function tryResolvePending(item: ItemInput): boolean {
    // "moong" after "kaunsi dal?" — a bare product answer resolves the pending line.
    if (item.quantity !== null) return false;
    const pending = [...items].reverse().find((l) => l.unresolved?.reason === "MULTIPLE_VARIANTS");
    if (!pending || !pending.unresolved) return false;
    const pool = pending.unresolved.candidates
      .map((c) => productById.get(c.productId))
      .filter((p): p is CatalogProduct => Boolean(p));
    const match = matchProduct(item.product_query, pool, hintsOf(item));
    if (match.kind !== "resolved") return false;
    resolveWith(pending, match.product);
    return true;
  }

  function addItem(item: ItemInput) {
    const query = (item.product_query ?? "").trim();
    if (!query) {
      errors.push({ code: "PRODUCT_MISSING", message: "Which product?" });
      return;
    }
    if (item.quantity !== null && (!Number.isFinite(item.quantity) || item.quantity <= 0)) {
      errors.push({ code: "INVALID_QUANTITY", message: `Invalid quantity for ${query}` });
      return;
    }
    // A measured amount on a packaged product ("Maggi 70 gram") is also a pack-size hint.
    const measured = !item.pack_size && item.quantity !== null && item.unit ? measureToBase(item.quantity, item.unit) : null;
    const impliedPack: PackSize | null = item.pack_size ?? (measured ? { value: measured.value, unit: measured.base } : null);
    const pool = (item.candidate_ids ?? []).map((id) => productById.get(id)).filter((p): p is CatalogProduct => Boolean(p?.isActive));
    const hints = { ...hintsOf(item), packSize: impliedPack };
    const match = pool.length ? narrowCandidates(pool, hints) : matchProduct(query, ctx.catalog, hints);
    if (match.kind === "resolved") {
      addResolved(match.product, query, item.quantity, item.unit, item.pack_size ?? null, item);
      return;
    }
    const reason: UnresolvedReason =
      match.kind === "none" ? "UNKNOWN_PRODUCT" : match.hintMismatch && impliedPack ? "UNIT_INCOMPATIBLE" : "MULTIPLE_VARIANTS";
    const candidates = match.kind === "none" ? match.suggestions : match.candidates;
    items.push({
      lineId: nextLineId(),
      query,
      productId: null,
      productName: null,
      variant: null,
      baseUnit: null,
      sellUnit: null,
      unitsPerSellUnit: null,
      quantityBaseUnits: 0,
      spokenQuantity: item.quantity,
      spokenUnit: item.unit,
      catalogRatePaise: null,
      priceVersionAtAdd: null,
      override: null,
      unresolved: { reason, candidates: candidates.slice(0, 6).map(toCandidate) },
      unusualQuantity: null,
      lineRev: 1,
    });
    applied++;
    messages.push(
      reason === "UNKNOWN_PRODUCT"
        ? `"${query}" is not in the catalog — kept for review`
        : `Which ${query}? ${candidates
            .slice(0, 4)
            .map((c) => productLabel(c))
            .join(" / ")}`,
    );
  }

  function addResolved(
    product: CatalogProduct,
    query: string,
    quantity: number | null,
    unit: SpokenUnit | null,
    packSize: PackSize | null,
    item: ItemInput | null,
  ) {
    const count = packSize && quantity !== null && !isMeasureUnit(unit) ? quantity : null;
    const qty = normalizeQuantity(product, packSize && count !== null ? packSize.value : quantity, packSize && count !== null ? packSize.unit : unit, count);
    const existing = items.find((l) => l.productId === product.productId && !l.unresolved);
    if (qty.ok && existing) {
      setQuantity(existing, null, null, "INCREMENT", qty.quantityBaseUnits);
      if (item?.spoken_rate_paise) proposeRate(existing, item.spoken_rate_paise, item.spoken_price_kind ?? "UNIT_RATE", item.rate_unit ?? null);
      return;
    }
    const line: OrderLine = {
      lineId: nextLineId(),
      query,
      productId: product.productId,
      productName: product.name,
      variant: product.variant,
      baseUnit: product.baseUnit,
      sellUnit: product.sellUnit,
      unitsPerSellUnit: product.unitsPerSellUnit,
      quantityBaseUnits: qty.ok ? qty.quantityBaseUnits : 0,
      spokenQuantity: quantity,
      spokenUnit: unit,
      catalogRatePaise: product.sellingPricePaise,
      priceVersionAtAdd: product.priceVersion,
      override: null,
      unresolved: qty.ok ? null : { reason: qty.reason, candidates: qty.reason === "UNIT_INCOMPATIBLE" ? siblings(product) : [] },
      unusualQuantity: null,
      lineRev: 1,
    };
    if (qty.ok) checkBounds(line);
    items.push(line);
    applied++;
    messages.push(qty.ok ? `Added ${describeLine(line)}` : `${productLabel(product)}: ${qty.message}`);
    if (qty.ok && item?.spoken_rate_paise) {
      proposeRate(line, item.spoken_rate_paise, item.spoken_price_kind ?? "UNIT_RATE", item.rate_unit ?? null);
    }
  }

  function siblings(product: CatalogProduct): ReturnType<typeof toCandidate>[] {
    const m = matchProduct(product.name, ctx.catalog);
    const pool = m.kind === "ambiguous" ? m.candidates : m.kind === "resolved" ? [m.product] : [product];
    return pool.slice(0, 6).map(toCandidate);
  }

  function setQuantity(
    line: OrderLine,
    quantity: number | null,
    unit: SpokenUnit | null,
    mode: "SET" | "INCREMENT",
    preNormalized?: number,
  ) {
    const product = lineProduct(line);
    if (!product) {
      // Unresolved line — keep the spoken quantity until a product is chosen.
      line.spokenQuantity = quantity;
      line.spokenUnit = unit;
      line.lineRev++;
      touched.add(line.lineId);
      applied++;
      messages.push(`Updated ${line.query}`);
      return;
    }
    let delta: number;
    if (preNormalized !== undefined) delta = preNormalized;
    else {
      const q = normalizeQuantity(product, quantity, unit);
      if (!q.ok) {
        errors.push({ code: q.reason, message: `${productLabel(product)}: ${q.message}` });
        return;
      }
      delta = q.quantityBaseUnits;
    }
    const next = mode === "SET" ? delta : line.quantityBaseUnits + delta;
    if (next <= 0) {
      items = items.filter((l) => l.lineId !== line.lineId);
      applied++;
      messages.push(`Removed ${describeLine(line)}`);
      return;
    }
    const before = line.quantityBaseUnits;
    line.quantityBaseUnits = next;
    if (unit) line.spokenUnit = unit;
    if (quantity !== null) line.spokenQuantity = quantity;
    if (line.unresolved && (line.unresolved.reason === "UNIT_MISSING" || line.unresolved.reason === "INVALID_QUANTITY" || line.unresolved.reason === "UNIT_INCOMPATIBLE")) {
      line.unresolved = null;
    }
    if (before !== next) invalidateOverride(line);
    checkBounds(line);
    touched.add(line.lineId);
    applied++;
    messages.push(`${describeLine(line)}`);
  }

  function checkBounds(line: OrderLine) {
    if (!line.baseUnit) return;
    if (line.quantityBaseUnits > MAX_QUANTITY[line.baseUnit]) {
      throw new ActionError("QUANTITY_TOO_LARGE", `${describeLine(line)} is above the allowed maximum`);
    }
    if (ctx.mode !== "receipt" && isUnusualQuantity(line.quantityBaseUnits, line.baseUnit)) {
      if (!line.unusualQuantity) line.unusualQuantity = { acknowledged: false };
    } else {
      line.unusualQuantity = null;
    }
  }

  function invalidateOverride(line: OrderLine) {
    line.lineRev++;
    if (!line.override) return;
    const ov: PriceOverride = line.override;
    if (ov.kind === "LINE_TOTAL") {
      // A total no longer applies to a new quantity; keep the implied rate as a proposal.
      line.override = { ...ov, kind: "UNIT_RATE", spokenAmountPaise: null, status: "PENDING", decidedBy: null, lineRev: line.lineRev };
    } else if (ov.status !== "PENDING") {
      line.override = { ...ov, status: "PENDING", decidedBy: null, lineRev: line.lineRev };
    } else {
      line.override = { ...ov, lineRev: line.lineRev };
    }
  }

  function resolveLine(
    line: OrderLine,
    action: Extract<OrderAction, { type: "resolve_clarification" }>,
  ) {
    const pool = (line.unresolved?.candidates ?? [])
      .map((c) => productById.get(c.productId))
      .filter((p): p is CatalogProduct => Boolean(p));
    let product: CatalogProduct | null = null;
    if (action.productId) {
      product = productById.get(action.productId) ?? null;
      if (!product || !product.isActive) {
        errors.push({ code: "UNKNOWN_PRODUCT", message: "That product is not in the catalog" });
        return;
      }
    } else {
      const query = action.product_query || line.query;
      const match = matchProduct(query, pool.length ? pool : ctx.catalog, {
        packSize: action.pack_size ?? null,
        pricePaise: action.price_hint_paise ?? null,
        variantText: action.variant_hint ?? null,
      });
      if (match.kind === "resolved") product = match.product;
      else {
        errors.push({
          code: "STILL_AMBIGUOUS",
          message: `Still unclear: ${(match.kind === "ambiguous" ? match.candidates : pool).map(productLabel).join(" / ")}`,
        });
        return;
      }
    }
    resolveWith(line, product);
  }

  function resolveWith(line: OrderLine, product: CatalogProduct) {
    // Switching the pack on an already resolved line keeps the count on screen, not the first spoken one.
    const keepCount = line.productId && !line.unresolved && line.baseUnit === product.baseUnit && line.quantityBaseUnits > 0;
    let qty = keepCount ? ({ ok: true, quantityBaseUnits: line.quantityBaseUnits } as const) : normalizeQuantity(product, line.spokenQuantity, line.spokenUnit);
    if (!qty.ok && product.baseUnit === "unit") {
      // Packaged choice after a size mismatch: count the spoken number of packs, else one.
      const count = line.spokenQuantity && !isMeasureUnit(line.spokenUnit) && Number.isInteger(line.spokenQuantity) ? line.spokenQuantity : 1;
      qty = { ok: true, quantityBaseUnits: count };
    }
    const existing = items.find((l) => l.productId === product.productId && !l.unresolved && l.lineId !== line.lineId);
    if (qty.ok && existing) {
      merged.add(line.lineId);
      items = items.filter((l) => l.lineId !== line.lineId);
      setQuantity(existing, null, null, "INCREMENT", qty.quantityBaseUnits);
      return;
    }
    if (line.productId !== product.productId) line.override = null; // a proposal belonged to the other pack
    line.productId = product.productId;
    line.productName = product.name;
    line.variant = product.variant;
    line.baseUnit = product.baseUnit;
    line.sellUnit = product.sellUnit;
    line.unitsPerSellUnit = product.unitsPerSellUnit;
    line.catalogRatePaise = product.sellingPricePaise;
    line.priceVersionAtAdd = product.priceVersion;
    line.quantityBaseUnits = qty.ok ? qty.quantityBaseUnits : 0;
    line.unresolved = qty.ok ? null : { reason: qty.reason, candidates: [] };
    line.lineRev++;
    if (qty.ok) checkBounds(line);
    touched.add(line.lineId);
    applied++;
    messages.push(qty.ok ? `Added ${describeLine(line)}` : `${productLabel(product)}: ${qty.message}`);
  }

  function proposeRate(line: OrderLine, ratePaise: number, kind: OverrideKind, rateUnit: SpokenUnit | null) {
    if (ctx.mode === "receipt") return; // stock receipts carry no prices
    const product = lineProduct(line);
    if (!product || line.catalogRatePaise === null || !line.unitsPerSellUnit || line.quantityBaseUnits <= 0) {
      errors.push({ code: "PRODUCT_UNRESOLVED", message: "Resolve the product before proposing a price" });
      return;
    }
    assertRate(ratePaise);
    let proposedRatePaise: number;
    let spokenAmountPaise: number | null = null;
    if (kind === "LINE_TOTAL") {
      spokenAmountPaise = ratePaise;
      proposedRatePaise = Math.max(1, Math.round((ratePaise * line.unitsPerSellUnit) / line.quantityBaseUnits));
      if (lineAmountPaise(line.quantityBaseUnits, line.catalogRatePaise, line.unitsPerSellUnit) === ratePaise) {
        messages.push(`${describeLine(line)} matches the catalog price`);
        return;
      }
    } else {
      proposedRatePaise = convertRate(ratePaise, rateUnit, product);
      if (proposedRatePaise === line.catalogRatePaise) {
        messages.push(`${describeLine(line)} matches the catalog price`);
        return;
      }
    }
    const ownerDecides = ctx.actor.role === "OWNER" && !ctx.pricesNeedApproval;
    line.override = {
      proposedRatePaise,
      kind,
      spokenAmountPaise,
      status: ownerDecides ? "APPROVED" : "PENDING",
      proposedBy: ctx.actor.uid,
      decidedBy: ownerDecides ? ctx.actor.uid : null,
      lineRev: line.lineRev,
    };
    touched.add(line.lineId);
    applied++;
    messages.push(
      ownerDecides
        ? `Rate ${formatPaise(proposedRatePaise)} set for ${describeLine(line)}`
        : `Proposed ${formatPaise(proposedRatePaise)} for ${describeLine(line)} — needs owner approval`,
    );
  }
}

function hintsOf(item: ItemInput): MatchHints {
  return {
    packSize: item.pack_size ?? null,
    pricePaise: item.price_hint_paise ?? null,
    variantText: item.variant_hint ?? null,
  };
}

function assertRate(ratePaise: number) {
  if (!Number.isSafeInteger(ratePaise) || ratePaise <= 0 || ratePaise > 10_000_000) {
    throw new ActionError("INVALID_PRICE", "Price must be a positive amount");
  }
}

/** Convert a spoken rate per (kg|g|l|ml|packet…) to a rate per the product's sell unit. */
export function convertRate(ratePaise: number, rateUnit: SpokenUnit | null, product: Pick<CatalogProduct, "baseUnit" | "unitsPerSellUnit">): number {
  if (!rateUnit) return ratePaise;
  if (isMeasureUnit(rateUnit)) {
    const base = measureToBase(1, rateUnit);
    if (!base || base.base !== product.baseUnit) return ratePaise;
    return Math.round((ratePaise * product.unitsPerSellUnit) / base.value);
  }
  return product.baseUnit === "unit" ? ratePaise : ratePaise;
}

export function describeLine(line: OrderLine): string {
  const name = line.productName ? (line.variant ? `${line.productName} ${line.variant}` : line.productName) : line.query;
  if (!line.productId || line.quantityBaseUnits <= 0) return name;
  return `${name} ${formatQuantity(line.quantityBaseUnits, line.baseUnit, line.sellUnit)}`;
}

function diffLines(before: OrderLine[], after: OrderLine[], merged: Set<string>): LineChange[] {
  const old = new Map(before.map((l) => [l.lineId, l]));
  const next = new Map(after.map((l) => [l.lineId, l]));
  const describe = (kind: LineChangeKind, line: OrderLine, from: OrderLine | null, to: OrderLine | null): LineChange => ({
    lineId: line.lineId,
    kind,
    productId: line.productId,
    name: line.productName ?? line.query,
    variant: line.variant,
    baseUnit: line.baseUnit,
    sellUnit: line.sellUnit,
    fromBaseUnits: from && from.productId ? from.quantityBaseUnits : null,
    toBaseUnits: to && to.productId ? to.quantityBaseUnits : null,
  });
  const out: LineChange[] = [];
  for (const line of after) {
    const prev = old.get(line.lineId);
    if (!prev) out.push(describe("added", line, null, line));
    else if (prev.unresolved && !line.unresolved) out.push(describe("resolved", line, prev, line));
    else if (prev.productId !== line.productId || prev.quantityBaseUnits !== line.quantityBaseUnits || prev.spokenQuantity !== line.spokenQuantity) out.push(describe("updated", line, prev, line));
    else if (JSON.stringify(prev.override) !== JSON.stringify(line.override)) out.push(describe("price", line, prev, line));
  }
  for (const line of before) if (!next.has(line.lineId) && !merged.has(line.lineId)) out.push(describe("removed", line, line, null));
  return out;
}
