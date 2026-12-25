// Spoken languages, shared by the server and the language picker.
// Codes follow Sarvam's published list for Saaras v4 (REST) and Bulbul v4 Flash, checked
// 25 December 2026. Odia is `od-IN` on both endpoints (its Bulbul persona ids use `or`).

/** The 11 languages that Saaras, Sarvam 105B and Bulbul all document. */
export const VOICE_LANGUAGES = ["en", "hi", "bn", "gu", "kn", "ml", "mr", "od", "pa", "ta", "te"] as const;
export type VoiceLanguage = (typeof VOICE_LANGUAGES)[number];

/** Hinglish is a mixed way of speaking Hindi and English, not a language of its own. */
export const REPLY_STYLES = [...VOICE_LANGUAGES, "hinglish"] as const;
export type ReplyStyle = (typeof REPLY_STYLES)[number];

export const INPUT_CHOICES = ["auto", ...REPLY_STYLES] as const;
export type InputChoice = (typeof INPUT_CHOICES)[number];
export type ReplyChoice = InputChoice;

export type SpeechCode = "en-IN" | "hi-IN" | "bn-IN" | "gu-IN" | "kn-IN" | "ml-IN" | "mr-IN" | "od-IN" | "pa-IN" | "ta-IN" | "te-IN";

export interface LanguageInfo {
  code: SpeechCode;
  english: string;
  native: string;
  /** Example order in the language, used as the mic prompt. */
  example: string;
}

export const LANGUAGE_INFO: Record<ReplyStyle, LanguageInfo> = {
  hinglish: { code: "hi-IN", english: "Hinglish", native: "Hinglish (हिंदी + English)", example: "आधा किलो चावल और दो packet Maggi" },
  en: { code: "en-IN", english: "English", native: "English", example: "Half a kilo of rice and two packets of Maggi" },
  hi: { code: "hi-IN", english: "Hindi", native: "हिन्दी", example: "आधा किलो चावल और दो पैकेट मैगी" },
  bn: { code: "bn-IN", english: "Bengali", native: "বাংলা", example: "আধা কেজি চাল আর দুই প্যাকেট ম্যাগি" },
  gu: { code: "gu-IN", english: "Gujarati", native: "ગુજરાતી", example: "અડધો કિલો ચોખા અને બે પેકેટ મેગી" },
  kn: { code: "kn-IN", english: "Kannada", native: "ಕನ್ನಡ", example: "ಅರ್ಧ ಕೆಜಿ ಅಕ್ಕಿ ಮತ್ತು ಎರಡು ಪ್ಯಾಕೆಟ್ ಮ್ಯಾಗಿ" },
  ml: { code: "ml-IN", english: "Malayalam", native: "മലയാളം", example: "അര കിലോ അരിയും രണ്ട് പാക്കറ്റ് മാഗിയും" },
  mr: { code: "mr-IN", english: "Marathi", native: "मराठी", example: "अर्धा किलो तांदूळ आणि दोन पॅकेट मॅगी" },
  od: { code: "od-IN", english: "Odia", native: "ଓଡ଼ିଆ", example: "ଅଧା କିଲୋ ଚାଉଳ ଆଉ ଦୁଇ ପ୍ୟାକେଟ ମ୍ୟାଗି" },
  pa: { code: "pa-IN", english: "Punjabi", native: "ਪੰਜਾਬੀ", example: "ਅੱਧਾ ਕਿਲੋ ਚੌਲ ਤੇ ਦੋ ਪੈਕੇਟ ਮੈਗੀ" },
  ta: { code: "ta-IN", english: "Tamil", native: "தமிழ்", example: "அரை கிலோ அரிசி, இரண்டு பாக்கெட் மேகி" },
  te: { code: "te-IN", english: "Telugu", native: "తెలుగు", example: "అర కిలో బియ్యం, రెండు ప్యాకెట్లు మ్యాగీ" },
};

/** Saaras also recognizes these. BoloCart shows the text but has no spoken reply for them. */
const INPUT_ONLY: Record<string, string> = {
  "as-IN": "Assamese", "ur-IN": "Urdu", "ne-IN": "Nepali", "kok-IN": "Konkani", "ks-IN": "Kashmiri", "sd-IN": "Sindhi",
  "sa-IN": "Sanskrit", "sat-IN": "Santali", "mni-IN": "Manipuri", "brx-IN": "Bodo", "mai-IN": "Maithili", "doi-IN": "Dogri",
};

export function languageName(code: string | null | undefined): string | null {
  if (!code) return null;
  return VOICE_LANGUAGES.map((l) => LANGUAGE_INFO[l]).find((l) => l.code === code)?.english ?? INPUT_ONLY[code] ?? null;
}

/** Saaras language parameter. `unknown` asks it to detect the language. */
export function speechCode(choice: InputChoice): SpeechCode | "unknown" {
  return choice === "auto" ? "unknown" : LANGUAGE_INFO[choice].code;
}

/**
 * Pick the reply language. A manual choice always wins; "auto" follows the speaker.
 * A very short answer ("₹20 वाली", "1 packet") is weak evidence: detection can land on a neighbouring
 * language, so the conversation keeps its language until a few real words say otherwise.
 * Returns null when the detected language has no spoken reply, so the caller can say so
 * instead of quietly answering in Hindi.
 */
export function resolveReplyStyle(reply: ReplyChoice, input: InputChoice, detected: string | null, transcript: string, previous: ReplyStyle | null = null): ReplyStyle | null {
  if (reply !== "auto") return reply;
  if (input !== "auto") return input;
  if (!detected) return previous ?? "en";
  if (previous && LANGUAGE_INFO[previous].code !== detected) {
    // Brand names, units and numbers are Latin in every language, so they only count as English.
    const words = transcript.split(/\s+/).filter((w) => (detected === "en-IN" ? /[A-Za-z]{2,}/.test(w) : /[^\u0000-\u024f\u2000-\u20cf]/.test(w)));
    if (words.length < 3) return previous;
  }
  if (detected === "hi-IN") return /[A-Za-z]{3,}/.test(transcript) ? "hinglish" : "hi";
  return VOICE_LANGUAGES.find((l) => LANGUAGE_INFO[l].code === detected) ?? null;
}

const SCRIPTS: Record<ReplyStyle, RegExp> = {
  en: /[A-Za-z]/, hi: /[ऀ-ॿ]/, hinglish: /[ऀ-ॿ]/, mr: /[ऀ-ॿ]/, bn: /[ঀ-৿]/, gu: /[઀-૿]/,
  kn: /[ಀ-೿]/, ml: /[ഀ-ൿ]/, od: /[଀-୿]/, pa: /[਀-੿]/, ta: /[஀-௿]/, te: /[ఀ-౿]/,
};
export const inScript = (text: string, style: ReplyStyle) => SCRIPTS[style].test(text);

/** Digits in every script Saaras may return → ASCII, so numbers compare the same way. */
export function asciiDigits(text: string): string {
  return text.normalize("NFC").replace(/[०-९০-৯੦-੯૦-૯୦-୯௦-௯౦-౯೦-೯൦-൯۰-۹]/g, (d) => {
    const cp = d.codePointAt(0)!;
    // Indic digit blocks start at …6 (०=U+0966); extended Arabic digits start at U+06F0.
    return String((cp & 0xf) - (cp >= 0x6f0 && cp <= 0x6f9 ? 0 : 6));
  });
}
