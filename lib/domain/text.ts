// Text normalization shared by catalog matching and the demo voice parser.
// Handles Latin Hinglish ("aadha kilo chaawal") and Devanagari ("आधा किलो चावल")
// by transliterating Devanagari to an approximate Latin form and then reducing
// both to a loose phonetic key so spelling variants collide.

const CONSONANTS: Record<string, string> = {
  "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "n",
  "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "n",
  "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n",
  "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
  "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m",
  "य": "y", "र": "r", "ल": "l", "व": "v", "श": "sh",
  "ष": "sh", "स": "s", "ह": "h", "ळ": "l",
};

const NUKTA_CONSONANTS: Record<string, string> = {
  "ड": "r", "ढ": "rh", "क": "q", "ख": "kh", "ग": "g", "ज": "z", "फ": "f",
};

const PRECOMPOSED: Record<string, string> = {
  "ड़": "r", "ढ़": "rh", "क़": "q", "ख़": "kh", "ग़": "g", "ज़": "z", "फ़": "f",
};

const VOWELS: Record<string, string> = {
  "अ": "a", "आ": "aa", "इ": "i", "ई": "ee", "उ": "u", "ऊ": "oo", "ऋ": "ri",
  "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "ऑ": "o",
};

const MATRAS: Record<string, string> = {
  "ा": "aa", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo", "ृ": "ri",
  "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o",
};

const DIGITS: Record<string, string> = {
  "०": "0", "१": "1", "२": "2", "३": "3", "४": "4", "५": "5", "६": "6", "७": "7", "८": "8", "९": "9",
};

const VIRAMA = "्";
const NUKTA = "़";
const ANUSVARA = new Set(["ं", "ँ"]);

function isDevanagariLetter(c: string | undefined): boolean {
  if (!c) return false;
  return Boolean(CONSONANTS[c] || PRECOMPOSED[c] || VOWELS[c] || MATRAS[c]) || ANUSVARA.has(c) || c === NUKTA || c === "ः";
}

export function hasDevanagari(text: string): boolean {
  return /[ऀ-ॿ]/.test(text);
}

/** Approximate Devanagari → Latin transliteration with final-schwa deletion. */
export function transliterate(text: string): string {
  if (!hasDevanagari(text)) return text;
  const chars = Array.from(text.normalize("NFC"));
  let out = "";
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];
    if (PRECOMPOSED[ch] || CONSONANTS[ch]) {
      let latin = PRECOMPOSED[ch] ?? CONSONANTS[ch];
      let j = i + 1;
      if (next === NUKTA && NUKTA_CONSONANTS[ch]) {
        latin = NUKTA_CONSONANTS[ch];
        j = i + 2;
      }
      const after = chars[j];
      if (after === VIRAMA) {
        out += latin;
        i = j;
        continue;
      }
      if (after && MATRAS[after]) {
        out += latin + MATRAS[after];
        i = j;
        continue;
      }
      // inherent schwa, dropped at word end
      out += isDevanagariLetter(after) ? latin + "a" : latin;
      i = j - 1;
      continue;
    }
    if (VOWELS[ch]) {
      out += VOWELS[ch];
      continue;
    }
    if (MATRAS[ch]) {
      out += MATRAS[ch];
      continue;
    }
    if (ANUSVARA.has(ch)) {
      out += "n";
      continue;
    }
    if (ch === "ः") {
      out += "h";
      continue;
    }
    if (ch === "।" || ch === "॥") {
      out += ".";
      continue;
    }
    if (DIGITS[ch]) {
      out += DIGITS[ch];
      continue;
    }
    if (ch === NUKTA || ch === VIRAMA) continue;
    out += ch;
  }
  return out;
}

/** Lowercase, transliterate, strip diacritics and punctuation, collapse whitespace. */
export function normalizeText(text: string): string {
  return transliterate(text)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’'`]/g, "")
    .replace(/[^a-z0-9.₹ ]+/g, " ")
    .replace(/(?<![0-9])\.|\.(?![0-9])/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Loose phonetic key for one word: aa→a, ee→i, w→v, kh→k, doubled letters → single… */
export function phoneticWord(word: string): string {
  let w = word.toLowerCase();
  if (/^[0-9.]+$/.test(w)) return w;
  w = w
    .replace(/chh/g, "ch")
    .replace(/kh/g, "k")
    .replace(/gh/g, "g")
    .replace(/jh/g, "j")
    .replace(/th/g, "t")
    .replace(/dh/g, "d")
    .replace(/ph/g, "f")
    .replace(/bh/g, "b")
    .replace(/sh/g, "s")
    .replace(/ck/g, "k")
    .replace(/c(?!h)/g, "k")
    .replace(/q/g, "k")
    .replace(/w/g, "v")
    .replace(/z/g, "j")
    .replace(/x/g, "ks")
    .replace(/ee/g, "i")
    .replace(/oo/g, "u")
    .replace(/ou/g, "u")
    .replace(/(.)\1+/g, "$1")
    .replace(/y$/g, "i")
    .replace(/([aeiou])h$/g, "$1");
  return w;
}

export function phoneticKey(text: string): string {
  return normalizeText(text)
    .split(" ")
    .filter(Boolean)
    .map(phoneticWord)
    .join(" ");
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}
