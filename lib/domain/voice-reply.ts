// Short spoken/visible replies, built ONLY from the validated result of a turn. No model
// writes these sentences, so a reply can never claim something the draft does not contain.
// Indic words use native script (Bulbul reads romanized Hindi poorly); brand names, sizes and
// numbers stay as they are in the catalog.
import type { ActionBatchResult, LineChange } from "./order-actions";
import type { BaseUnit, CatalogProduct, OrderLine, SellUnit } from "./types";
import { inScript, type ReplyStyle } from "./languages";

export type ReplyKind = "question" | "readback" | "retry";
export interface VoiceReply {
  kind: ReplyKind;
  text: string;
}

interface Phrases {
  units: { g: string; kg: string; ml: string; l: string; packet: string; bottle: string; piece: string; rupees: string };
  or: string;
  stop: string;
  added: (list: string) => string;
  addedCount: (n: number) => string;
  now: (name: string, qty: string) => string;
  removed: (list: string) => string;
  undone: string;
  total: (rupees: string) => string;
  which: (item: string, options: string) => string;
  howMuch: (item: string) => string;
  notFound: (item: string) => string;
  check: (item: string, qty: string) => string;
  priceProposed: string;
  notUnderstood: string;
  cutOff: string;
}

const PHRASES: Record<ReplyStyle, Phrases> = {
  en: {
    units: { g: "grams", kg: "kilo", ml: "ml", l: "litre", packet: "packet", bottle: "bottle", piece: "piece", rupees: "rupees" },
    or: "or", stop: ".",
    added: (l) => `Added ${l}`, addedCount: (n) => `Added ${n} items`, now: (n, q) => `${n} is now ${q}`, removed: (l) => `Removed ${l}`,
    undone: "Last change undone", total: (r) => `Total ${r} rupees`, which: (i, o) => `Which ${i}? ${o}?`, howMuch: (i) => `How much ${i}?`,
    notFound: (i) => `${i} is not in the catalog`, check: (i, q) => `${i}, ${q}. Is that right?`, priceProposed: "The owner still has to approve that price",
    notUnderstood: "I didn't catch an item. Please say it again.", cutOff: "The last item was cut off. Please say it again.",
  },
  hi: {
    units: { g: "ग्राम", kg: "किलो", ml: "मिली", l: "लीटर", packet: "पैकेट", bottle: "बोतल", piece: "पीस", rupees: "रुपये" },
    or: "या", stop: "।",
    added: (l) => `${l} जोड़ दिया`, addedCount: (n) => `${n} सामान जोड़ दिए`, now: (n, q) => `${n} अब ${q}`, removed: (l) => `${l} हटा दिया`,
    undone: "पिछला बदलाव वापस कर दिया", total: (r) => `कुल ${r} रुपये`, which: (i, o) => `${i} कौन सा? ${o}?`, howMuch: (i) => `${i} कितना?`,
    notFound: (i) => `${i} सूची में नहीं मिला`, check: (i, q) => `${i}, ${q}, सही है?`, priceProposed: "यह दाम मालिक को मंज़ूर करना होगा",
    notUnderstood: "सामान समझ नहीं आया। फिर से बोलिए।", cutOff: "आखिरी सामान अधूरा रह गया। फिर से बोलिए।",
  },
  hinglish: {
    units: { g: "ग्राम", kg: "किलो", ml: "ml", l: "लीटर", packet: "packet", bottle: "bottle", piece: "piece", rupees: "रुपये" },
    or: "या", stop: "।",
    added: (l) => `${l} add कर दिया`, addedCount: (n) => `${n} items add कर दिए`, now: (n, q) => `${n} अब ${q}`, removed: (l) => `${l} हटा दिया`,
    undone: "Last change वापस कर दिया", total: (r) => `Total ${r} रुपये`, which: (i, o) => `${i} कौन सा? ${o}?`, howMuch: (i) => `${i} कितना?`,
    notFound: (i) => `${i} catalog में नहीं मिला`, check: (i, q) => `${i}, ${q}, सही है?`, priceProposed: "यह price owner को approve करना होगा",
    notUnderstood: "Item समझ नहीं आया। फिर से बोलिए।", cutOff: "Last item अधूरा रह गया। फिर से बोलिए।",
  },
  bn: {
    units: { g: "গ্রাম", kg: "কেজি", ml: "মিলি", l: "লিটার", packet: "প্যাকেট", bottle: "বোতল", piece: "পিস", rupees: "টাকা" },
    or: "নাকি", stop: "।",
    added: (l) => `${l} যোগ করা হয়েছে`, addedCount: (n) => `${n}টি জিনিস যোগ করা হয়েছে`, now: (n, q) => `${n} এখন ${q}`, removed: (l) => `${l} সরানো হয়েছে`,
    undone: "আগের পরিবর্তন ফিরিয়ে নেওয়া হয়েছে", total: (r) => `মোট ${r} টাকা`, which: (i, o) => `কোন ${i}? ${o}?`, howMuch: (i) => `${i} কতটা?`,
    notFound: (i) => `${i} তালিকায় পাওয়া যায়নি`, check: (i, q) => `${i}, ${q}, ঠিক আছে?`, priceProposed: "এই দাম মালিককে অনুমোদন করতে হবে",
    notUnderstood: "বুঝতে পারিনি। আবার বলুন।", cutOff: "শেষ জিনিসটা অসম্পূর্ণ শোনা গেছে। আবার বলুন।",
  },
  gu: {
    units: { g: "ગ્રામ", kg: "કિલો", ml: "મિલી", l: "લિટર", packet: "પેકેટ", bottle: "બોટલ", piece: "નંગ", rupees: "રૂપિયા" },
    or: "કે", stop: ".",
    added: (l) => `${l} ઉમેર્યું`, addedCount: (n) => `${n} વસ્તુ ઉમેરી`, now: (n, q) => `${n} હવે ${q}`, removed: (l) => `${l} કાઢી નાખ્યું`,
    undone: "છેલ્લો ફેરફાર પાછો લીધો", total: (r) => `કુલ ${r} રૂપિયા`, which: (i, o) => `કયું ${i}? ${o}?`, howMuch: (i) => `${i} કેટલું?`,
    notFound: (i) => `${i} યાદીમાં મળ્યું નહીં`, check: (i, q) => `${i}, ${q}, બરાબર છે?`, priceProposed: "આ ભાવ માલિકે મંજૂર કરવો પડશે",
    notUnderstood: "સમજાયું નહીં. ફરી બોલો.", cutOff: "છેલ્લી વસ્તુ અધૂરી સંભળાઈ. ફરી બોલો.",
  },
  kn: {
    units: { g: "ಗ್ರಾಂ", kg: "ಕೆಜಿ", ml: "ಮಿಲಿ", l: "ಲೀಟರ್", packet: "ಪ್ಯಾಕೆಟ್", bottle: "ಬಾಟಲ್", piece: "ಪೀಸ್", rupees: "ರೂಪಾಯಿ" },
    or: "ಅಥವಾ", stop: ".",
    added: (l) => `${l} ಸೇರಿಸಲಾಗಿದೆ`, addedCount: (n) => `${n} ವಸ್ತುಗಳನ್ನು ಸೇರಿಸಲಾಗಿದೆ`, now: (n, q) => `${n} ಈಗ ${q}`, removed: (l) => `${l} ತೆಗೆದುಹಾಕಲಾಗಿದೆ`,
    undone: "ಕೊನೆಯ ಬದಲಾವಣೆ ರದ್ದು ಮಾಡಲಾಗಿದೆ", total: (r) => `ಒಟ್ಟು ${r} ರೂಪಾಯಿ`, which: (i, o) => `ಯಾವ ${i}? ${o}?`, howMuch: (i) => `${i} ಎಷ್ಟು?`,
    notFound: (i) => `${i} ಪಟ್ಟಿಯಲ್ಲಿ ಸಿಗಲಿಲ್ಲ`, check: (i, q) => `${i}, ${q}, ಸರಿಯೇ?`, priceProposed: "ಈ ಬೆಲೆಯನ್ನು ಮಾಲೀಕರು ಒಪ್ಪಬೇಕು",
    notUnderstood: "ಅರ್ಥವಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಹೇಳಿ.", cutOff: "ಕೊನೆಯ ವಸ್ತು ಪೂರ್ತಿ ಕೇಳಿಸಲಿಲ್ಲ. ಮತ್ತೆ ಹೇಳಿ.",
  },
  ml: {
    units: { g: "ഗ്രാം", kg: "കിലോ", ml: "മില്ലി", l: "ലിറ്റർ", packet: "പാക്കറ്റ്", bottle: "കുപ്പി", piece: "എണ്ണം", rupees: "രൂപ" },
    or: "അതോ", stop: ".",
    added: (l) => `${l} ചേർത്തു`, addedCount: (n) => `${n} സാധനങ്ങൾ ചേർത്തു`, now: (n, q) => `${n} ഇപ്പോൾ ${q}`, removed: (l) => `${l} ഒഴിവാക്കി`,
    undone: "അവസാന മാറ്റം പിൻവലിച്ചു", total: (r) => `ആകെ ${r} രൂപ`, which: (i, o) => `ഏത് ${i}? ${o}?`, howMuch: (i) => `${i} എത്ര?`,
    notFound: (i) => `${i} പട്ടികയിൽ കണ്ടില്ല`, check: (i, q) => `${i}, ${q}, ശരിയാണോ?`, priceProposed: "ഈ വില ഉടമ അംഗീകരിക്കണം",
    notUnderstood: "മനസ്സിലായില്ല. വീണ്ടും പറയൂ.", cutOff: "അവസാനത്തെ സാധനം മുഴുവൻ കേട്ടില്ല. വീണ്ടും പറയൂ.",
  },
  mr: {
    units: { g: "ग्रॅम", kg: "किलो", ml: "मिली", l: "लिटर", packet: "पॅकेट", bottle: "बाटली", piece: "नग", rupees: "रुपये" },
    or: "की", stop: ".",
    added: (l) => `${l} जोडले`, addedCount: (n) => `${n} वस्तू जोडल्या`, now: (n, q) => `${n} आता ${q}`, removed: (l) => `${l} काढून टाकले`,
    undone: "शेवटचा बदल मागे घेतला", total: (r) => `एकूण ${r} रुपये`, which: (i, o) => `कोणते ${i}? ${o}?`, howMuch: (i) => `${i} किती?`,
    notFound: (i) => `${i} यादीत सापडले नाही`, check: (i, q) => `${i}, ${q}, बरोबर आहे?`, priceProposed: "हा भाव मालकांनी मंजूर करावा लागेल",
    notUnderstood: "समजले नाही. पुन्हा सांगा.", cutOff: "शेवटची वस्तू अर्धवट राहिली. पुन्हा सांगा.",
  },
  od: {
    units: { g: "ଗ୍ରାମ", kg: "କିଲୋ", ml: "ମିଲି", l: "ଲିଟର", packet: "ପ୍ୟାକେଟ", bottle: "ବୋତଲ", piece: "ପିସ", rupees: "ଟଙ୍କା" },
    or: "ନା", stop: "।",
    added: (l) => `${l} ଯୋଡ଼ାଗଲା`, addedCount: (n) => `${n}ଟି ଜିନିଷ ଯୋଡ଼ାଗଲା`, now: (n, q) => `${n} ଏବେ ${q}`, removed: (l) => `${l} ହଟାଇ ଦିଆଗଲା`,
    undone: "ଶେଷ ପରିବର୍ତ୍ତନ ଫେରାଇ ନିଆଗଲା", total: (r) => `ମୋଟ ${r} ଟଙ୍କା`, which: (i, o) => `କେଉଁ ${i}? ${o}?`, howMuch: (i) => `${i} କେତେ?`,
    notFound: (i) => `${i} ତାଲିକାରେ ମିଳିଲା ନାହିଁ`, check: (i, q) => `${i}, ${q}, ଠିକ୍ ଅଛି?`, priceProposed: "ଏହି ଦାମ ମାଲିକଙ୍କୁ ମଞ୍ଜୁର କରିବାକୁ ପଡ଼ିବ",
    notUnderstood: "ବୁଝିପାରିଲି ନାହିଁ। ପୁଣି କୁହନ୍ତୁ।", cutOff: "ଶେଷ ଜିନିଷଟି ଅଧା ଶୁଣାଗଲା। ପୁଣି କୁହନ୍ତୁ।",
  },
  pa: {
    units: { g: "ਗ੍ਰਾਮ", kg: "ਕਿਲੋ", ml: "ਮਿਲੀ", l: "ਲੀਟਰ", packet: "ਪੈਕੇਟ", bottle: "ਬੋਤਲ", piece: "ਪੀਸ", rupees: "ਰੁਪਏ" },
    or: "ਜਾਂ", stop: "।",
    added: (l) => `${l} ਜੋੜ ਦਿੱਤਾ`, addedCount: (n) => `${n} ਚੀਜ਼ਾਂ ਜੋੜ ਦਿੱਤੀਆਂ`, now: (n, q) => `${n} ਹੁਣ ${q}`, removed: (l) => `${l} ਹਟਾ ਦਿੱਤਾ`,
    undone: "ਪਿਛਲੀ ਤਬਦੀਲੀ ਵਾਪਸ ਕਰ ਦਿੱਤੀ", total: (r) => `ਕੁੱਲ ${r} ਰੁਪਏ`, which: (i, o) => `${i} ਕਿਹੜਾ? ${o}?`, howMuch: (i) => `${i} ਕਿੰਨਾ?`,
    notFound: (i) => `${i} ਸੂਚੀ ਵਿੱਚ ਨਹੀਂ ਮਿਲਿਆ`, check: (i, q) => `${i}, ${q}, ਠੀਕ ਹੈ?`, priceProposed: "ਇਹ ਭਾਅ ਮਾਲਕ ਨੂੰ ਮਨਜ਼ੂਰ ਕਰਨਾ ਪਵੇਗਾ",
    notUnderstood: "ਸਮਝ ਨਹੀਂ ਆਇਆ। ਫਿਰ ਬੋਲੋ।", cutOff: "ਆਖਰੀ ਚੀਜ਼ ਅਧੂਰੀ ਰਹਿ ਗਈ। ਫਿਰ ਬੋਲੋ।",
  },
  ta: {
    units: { g: "கிராம்", kg: "கிலோ", ml: "மில்லி", l: "லிட்டர்", packet: "பாக்கெட்", bottle: "பாட்டில்", piece: "பீஸ்", rupees: "ரூபாய்" },
    or: "அல்லது", stop: ".",
    added: (l) => `${l} சேர்த்துவிட்டேன்`, addedCount: (n) => `${n} பொருட்கள் சேர்த்துவிட்டேன்`, now: (n, q) => `${n} இப்போது ${q}`, removed: (l) => `${l} நீக்கிவிட்டேன்`,
    undone: "கடைசி மாற்றத்தை நீக்கிவிட்டேன்", total: (r) => `மொத்தம் ${r} ரூபாய்`, which: (i, o) => `எந்த ${i}? ${o}?`, howMuch: (i) => `${i} எவ்வளவு?`,
    notFound: (i) => `${i} பட்டியலில் இல்லை`, check: (i, q) => `${i}, ${q}, சரியா?`, priceProposed: "இந்த விலையை உரிமையாளர் உறுதி செய்ய வேண்டும்",
    notUnderstood: "புரியவில்லை. மீண்டும் சொல்லுங்கள்.", cutOff: "கடைசி பொருள் முழுமையாகக் கேட்கவில்லை. மீண்டும் சொல்லுங்கள்.",
  },
  te: {
    units: { g: "గ్రాములు", kg: "కిలో", ml: "మిల్లీ", l: "లీటర్", packet: "ప్యాకెట్", bottle: "బాటిల్", piece: "పీస్", rupees: "రూపాయలు" },
    or: "లేదా", stop: ".",
    added: (l) => `${l} చేర్చాను`, addedCount: (n) => `${n} వస్తువులు చేర్చాను`, now: (n, q) => `${n} ఇప్పుడు ${q}`, removed: (l) => `${l} తీసేశాను`,
    undone: "చివరి మార్పు రద్దు చేశాను", total: (r) => `మొత్తం ${r} రూపాయలు`, which: (i, o) => `ఏ ${i}? ${o}?`, howMuch: (i) => `${i} ఎంత?`,
    notFound: (i) => `${i} జాబితాలో లేదు`, check: (i, q) => `${i}, ${q}, సరేనా?`, priceProposed: "ఈ ధరను యజమాని ఆమోదించాలి",
    notUnderstood: "అర్థం కాలేదు. మళ్ళీ చెప్పండి.", cutOff: "చివరి వస్తువు పూర్తిగా వినిపించలేదు. మళ్ళీ చెప్పండి.",
  },
};

export interface ReplyContext {
  style: ReplyStyle;
  mode: "order" | "receipt";
  /** Draft lines after the turn. */
  items: OrderLine[];
  catalog: CatalogProduct[];
  /** Part of the recording that was deliberately not applied. */
  cutOff?: boolean;
  /** The speaker asked for the total. */
  askedTotal?: boolean;
}

const trim = (n: number) => String(Math.round(n * 1000) / 1000);
const rupees = (paise: number) => (paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2));

function quantityWords(base: number, baseUnit: BaseUnit | null, sellUnit: SellUnit | null, p: Phrases): string {
  if (baseUnit === "g") return base >= 1000 ? `${trim(base / 1000)} ${p.units.kg}` : `${base} ${p.units.g}`;
  if (baseUnit === "ml") return base >= 1000 ? `${trim(base / 1000)} ${p.units.l}` : `${base} ${p.units.ml}`;
  const unit = sellUnit === "bottle" ? p.units.bottle : sellUnit === "piece" ? p.units.piece : p.units.packet;
  return `${base} ${p === PHRASES.en && base !== 1 ? `${unit}s` : unit}`;
}

/** "70 g" / "500 ml" / "1 L" → spoken unit words. Other variants ("Classic") stay as written. */
function sizeWords(variant: string | null | undefined, p: Phrases): string {
  const m = /^(\d+(?:\.\d+)?)\s*(g|kg|ml|l)$/i.exec(variant ?? "");
  return m ? `${m[1]} ${p.units[m[2].toLowerCase() as "g" | "kg" | "ml" | "l"]}` : variant ?? "";
}

/** The shop's own word for a product in the reply script when the catalog has one, else the catalog name. */
function spokenName(productId: string | null, fallback: string, ctx: ReplyContext): string {
  const product = productId ? ctx.catalog.find((c) => c.productId === productId) : null;
  if (!product) return fallback;
  if (ctx.style === "en") return product.name;
  // Marathi shares Devanagari with Hindi, so a Hindi alias would be the wrong word there.
  const alias = ctx.style === "mr" ? undefined : product.aliases.find((a) => inScript(a, ctx.style));
  return alias ?? product.name;
}

export function composeReply(result: ActionBatchResult | null, ctx: ReplyContext): VoiceReply {
  const p = PHRASES[ctx.style];
  const parts: string[] = [];
  const say = (text: string) => parts.push(/[.?।!]$/.test(text) ? text : text + p.stop);
  const name = (c: { productId: string | null; name: string }) => spokenName(c.productId, c.name, ctx);
  const withQty = (c: LineChange, base: number | null) => (base && base > 0 ? `${name(c)} ${quantityWords(base, c.baseUnit, c.sellUnit, p)}` : name(c));

  if (!result) return { kind: "retry", text: ctx.cutOff ? p.cutOff : p.notUnderstood };

  const settled = result.changes.filter((c) => !ctx.items.find((l) => l.lineId === c.lineId)?.unresolved);
  const added = settled.filter((c) => c.kind === "added" || c.kind === "resolved");
  const updated = settled.filter((c) => c.kind === "updated");
  const removed = settled.filter((c) => c.kind === "removed");

  if (result.undone) say(p.undone);
  else {
    if (added.length > 3) say(p.addedCount(added.length));
    else if (added.length) say(p.added(added.map((c) => withQty(c, c.toBaseUnits)).join(", ")));
    for (const c of updated.slice(0, 2)) if (c.toBaseUnits) say(p.now(name(c), quantityWords(c.toBaseUnits, c.baseUnit, c.sellUnit, p)));
    if (removed.length) say(p.removed(removed.slice(0, 3).map(name).join(", ")));
    if (settled.some((c) => ctx.items.find((l) => l.lineId === c.lineId)?.override?.status === "PENDING")) say(p.priceProposed);
  }

  // One question at a time, for the first line that still needs an answer.
  const open = ctx.items.find((l) => l.unresolved);
  const unusual = ctx.mode === "order" ? ctx.items.find((l) => l.unusualQuantity && !l.unusualQuantity.acknowledged) : undefined;
  if (ctx.cutOff) say(p.cutOff);
  else if (open?.unresolved) {
    const item = spokenName(open.unresolved.candidates[0]?.productId ?? open.productId, open.productName ?? open.query, ctx);
    if (open.unresolved.candidates.length > 1) {
      const names = new Set(open.unresolved.candidates.map((c) => c.name));
      const options = open.unresolved.candidates.slice(0, 3).map((c) => {
        const size = sizeWords(c.variant, p);
        const label = names.size > 1 || !size ? [c.name ?? c.label, size].filter(Boolean).join(" ") : size;
        return ctx.mode === "receipt" ? label : ctx.style === "en" ? `${label} for ${rupees(c.sellingPricePaise)} rupees` : `${label} ${rupees(c.sellingPricePaise)} ${p.units.rupees}`;
      });
      say(p.which(names.size > 1 ? open.query : item, options.join(`, ${p.or} `)));
    } else if (open.unresolved.reason === "UNKNOWN_PRODUCT") say(p.notFound(open.query));
    else say(p.howMuch(item));
  } else if (unusual) say(p.check(spokenName(unusual.productId, unusual.productName ?? unusual.query, ctx), quantityWords(unusual.quantityBaseUnits, unusual.baseUnit, unusual.sellUnit, p)));
  else if (ctx.mode === "order" && (settled.length || result.undone || ctx.askedTotal)) say(p.total(rupees(result.current_total_paise)));

  if (!parts.length) return { kind: "retry", text: p.notUnderstood };
  const last = parts[parts.length - 1];
  return { kind: ctx.cutOff ? "retry" : last.endsWith("?") ? "question" : "readback", text: parts.join(" ") };
}
