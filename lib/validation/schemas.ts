// Request and action schemas shared by server routes (and usable on the client).
// Every external input — including AI/voice output — is validated here first.
import { z } from "zod";
import { INPUT_CHOICES, REPLY_STYLES } from "@/lib/domain/languages";
import { PROPOSAL_OPS } from "@/lib/domain/voice-interpretation";

export const idSchema = z.string().regex(/^[A-Za-z0-9_-]{3,64}$/, "Invalid id");
const text = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) => z.string().trim().max(max).optional().nullable();

export const spokenUnitSchema = z.enum(["kg", "g", "l", "ml", "piece", "packet", "bottle"]);
export const packSizeSchema = z.object({ value: z.number().positive().max(100_000), unit: z.enum(["g", "ml"]) });
const qty = z.number().positive().max(100_000);
const paise = z.number().int().positive().max(10_000_000);

export const itemInputSchema = z.object({
  product_query: text(80),
  quantity: qty.nullable(),
  unit: spokenUnitSchema.nullable(),
  pack_size: packSizeSchema.nullable().optional(),
  variant_hint: z.string().trim().max(60).nullable().optional(),
  price_hint_paise: paise.nullable().optional(),
  spoken_rate_paise: paise.nullable().optional(),
  spoken_price_kind: z.enum(["UNIT_RATE", "LINE_TOTAL"]).nullable().optional(),
  rate_unit: spokenUnitSchema.nullable().optional(),
  candidate_ids: z.array(idSchema).max(12).nullable().optional(),
});

const lineRef = { lineId: z.string().max(100).nullable().optional(), product_query: z.string().trim().max(80).nullable().optional() };

export const orderActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("add_items"), items: z.array(itemInputSchema).min(1).max(25) }),
  z.object({ type: z.literal("add_product"), productId: idSchema, quantity: qty, unit: spokenUnitSchema.nullable() }),
  z.object({
    type: z.literal("update_quantity"),
    ...lineRef,
    quantity: qty,
    unit: spokenUnitSchema.nullable(),
    mode: z.enum(["SET", "INCREMENT"]),
    addIfMissing: z.boolean().optional(),
    pack_size: packSizeSchema.nullable().optional(),
  }),
  z.object({ type: z.literal("remove_item"), ...lineRef }),
  z.object({
    type: z.literal("resolve_clarification"),
    lineId: z.string().max(100).nullable().optional(),
    productId: idSchema.nullable().optional(),
    product_query: z.string().trim().max(80).nullable().optional(),
    variant_hint: z.string().trim().max(60).nullable().optional(),
    price_hint_paise: paise.nullable().optional(),
    pack_size: packSizeSchema.nullable().optional(),
  }),
  z.object({
    type: z.literal("propose_rate"),
    ...lineRef,
    rate_paise: paise,
    kind: z.enum(["UNIT_RATE", "LINE_TOTAL"]),
    rate_unit: spokenUnitSchema.nullable().optional(),
  }),
  z.object({ type: z.literal("undo") }),
  z.object({ type: z.literal("get_summary") }),
  z.object({ type: z.literal("approve_override"), lineId: z.string().max(100) }),
  z.object({ type: z.literal("reject_override"), lineId: z.string().max(100) }),
  z.object({ type: z.literal("set_rate"), lineId: z.string().max(100), rate_paise: paise }),
  z.object({ type: z.literal("ack_unusual_quantity"), lineId: z.string().max(100) }),
]);

export const actionBatchSchema = z.object({
  actionId: idSchema,
  expectedRevision: z.number().int().min(0).optional(),
  actions: z.array(orderActionSchema).min(1).max(20),
});

// Stores & team
export const languageSchema = z.enum(["hinglish", "hi", "en"]);
export const createStoreSchema = z.object({
  storeName: text(60),
  ownerName: text(40),
  preferredLanguage: languageSchema.default("hinglish"),
  address: optionalText(160),
  contactNumber: z.string().trim().regex(/^[0-9+ -]{0,16}$/).optional().nullable(),
  gstin: z.string().trim().max(20).optional().nullable(),
  sampleCatalog: z.boolean().default(false),
});
export const updateStoreSchema = z.object({
  name: text(60).optional(),
  preferredLanguage: languageSchema.optional(),
  taxEnabled: z.boolean().optional(),
  address: optionalText(160),
  contactNumber: z.string().trim().regex(/^[0-9+ -]{0,16}$/).optional().nullable(),
  gstin: z.string().trim().max(20).optional().nullable(),
});
export const inviteSchema = z.object({ expiresInHours: z.number().int().min(1).max(168).default(24) });
export const joinSchema = z.object({ code: z.string().trim().min(4).max(16), displayName: z.string().trim().max(40).optional() });
export const memberRefSchema = z.object({ uid: z.string().min(1).max(128) });
export const profileSchema = z.object({ displayName: text(40) });

// Orders
export const createOrderSchema = z.object({ orderId: idSchema });
export const submitSchema = z.object({ submissionId: idSchema, expectedRevision: z.number().int().min(0) });
export const returnSchema = z.object({ expectedRevision: z.number().int().min(0), note: text(200) });
export const cancelSchema = z.object({ reason: z.string().trim().max(200).optional() });
export const finalizeSchema = z.object({
  idempotencyKey: idSchema,
  expectedRevision: z.number().int().min(0),
  priceVersions: z.record(z.string(), z.number().int().min(0)),
  discountPaise: z.number().int().min(0).max(100_000_000).default(0),
  paymentMethod: z.enum(["CASH", "UPI", "OTHER"]),
  paymentStatus: z.enum(["RECEIVED", "PENDING"]),
});
export const voidSchema = z.object({
  reason: text(200),
  idempotencyKey: idSchema,
  returnedItems: z.array(z.object({ productId: idSchema, quantityBaseUnits: z.number().int().min(0).max(10_000_000) })).max(60),
});

// Catalog & inventory
export const taxConfigSchema = z.object({ mode: z.enum(["NONE", "INCLUSIVE", "EXCLUSIVE"]), rateBasisPoints: z.number().int().min(0).max(2800) });
const unitCombos: Record<string, string[]> = { g: ["kg", "g"], ml: ["l", "ml"], unit: ["packet", "piece", "bottle"] };
export const productCreateSchema = z
  .object({
    name: text(60),
    aliases: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
    category: text(40),
    variant: z.string().trim().max(30).nullable().optional(),
    packSize: packSizeSchema.nullable().optional(),
    baseUnit: z.enum(["g", "ml", "unit"]),
    sellUnit: z.enum(["kg", "g", "l", "ml", "piece", "packet", "bottle"]),
    sellingPricePaise: paise,
    openingStockBaseUnits: z.number().int().min(0).max(1_000_000_000).default(0),
    lowStockThresholdBaseUnits: z.number().int().min(0).max(1_000_000_000).default(0),
    taxConfiguration: taxConfigSchema.default({ mode: "NONE", rateBasisPoints: 0 }),
  })
  .refine((p) => unitCombos[p.baseUnit].includes(p.sellUnit), { message: "Sell unit does not match base unit", path: ["sellUnit"] });
export const productUpdateSchema = z.object({
  name: text(60).optional(),
  aliases: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  category: text(40).optional(),
  variant: z.string().trim().max(30).nullable().optional(),
  sellingPricePaise: paise.optional(),
  lowStockThresholdBaseUnits: z.number().int().min(0).max(1_000_000_000).optional(),
  taxConfiguration: taxConfigSchema.optional(),
  isActive: z.boolean().optional(),
});
export const adjustSchema = z.object({
  productId: idSchema,
  reason: z.enum(["DAMAGED", "WASTAGE", "MISSING", "CORRECTION", "RETURNED"]),
  deltaBaseUnits: z.number().int().refine((n) => n !== 0, "Quantity cannot be zero"),
  note: z.string().trim().max(200).optional(),
  idempotencyKey: idSchema,
});
export const receiptCreateSchema = z.object({ receiptId: idSchema });
export const receiveSchema = z.object({ receiptId: idSchema, expectedRevision: z.number().int().min(0) });

// Voice
export const voiceTargetSchema = z.enum(["order", "receipt"]);
export const voiceTranscriptSchema = z.object({
  target: voiceTargetSchema,
  targetId: idSchema,
  transcript: text(600),
  actionId: idSchema,
  source: z.enum(["browser-speech", "typed"]),
});
export const voiceTurnSchema = z.object({
  turnId: idSchema,
  target: voiceTargetSchema,
  targetId: idSchema,
  expectedRevision: z.coerce.number().int().min(0),
  input: z.enum(INPUT_CHOICES).default("auto"),
  reply: z.enum(INPUT_CHOICES).default("auto"),
  /** Why recording ended. Anything but a tap means the last words may be cut in half. */
  stoppedBy: z.enum(["user", "limit", "interrupted"]).default("user"),
  /** Language of the previous reply in this conversation; keeps very short answers from switching it. */
  previousReply: z.enum(REPLY_STYLES).optional(),
});

// Structured output of the language model. Shape and bounds only: meaning is checked in planActions().
const nullish = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (v === "" || v === undefined ? null : v), schema.nullable());
/** A mistyped key (seen live: "t10" for "c10") is dropped on its own; the spoken words still find the product. */
const keyOrNull = (pattern: RegExp) => z.preprocess((v) => (typeof v === "string" && pattern.test(v) ? v : null), z.string().nullable());
export const proposalSchema = z.object({
  op: z.enum(PROPOSAL_OPS),
  said: nullish(z.string().max(160)),
  products: z.preprocess((v) => (Array.isArray(v) ? v.filter((k) => typeof k === "string" && /^c\d{1,4}$/.test(k)).slice(0, 12) : []), z.array(z.string())),
  line: keyOrNull(/^L\d{1,3}$/),
  option: keyOrNull(/^[A-Fa-f]$/),
  quantity: nullish(z.number().min(0).max(100_000)),
  unit: nullish(spokenUnitSchema),
  pack_value: nullish(z.number().min(0).max(100_000)),
  pack_unit: nullish(z.enum(["g", "ml"])),
  price_rupees: nullish(z.number().min(0).max(100_000)),
  price_kind: nullish(z.enum(["pack_price", "rate", "line_total"])),
});
export const interpretationSchema = z.object({
  actions: z.array(proposalSchema).max(20),
  cut_off: z.boolean(),
  cut_off_text: nullish(z.string().max(300)),
});

export function unitsPerSellUnit(sellUnit: string): number {
  return sellUnit === "kg" || sellUnit === "l" ? 1000 : 1;
}
