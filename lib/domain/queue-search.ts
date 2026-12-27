// Finds a waiting order by who sent it or by its number. Runs on the list already on the phone.
import { hasDevanagari, phoneticKey, transliterate } from "./text";

interface QueueEntry {
  orderNumber: number;
  createdByName: string;
}

export interface QueueSearch {
  /** Set when the text is an order number: 41, 0041, #0041 and ४१ are all 41. */
  orderNumber: number | null;
  matches: (order: QueueEntry) => boolean;
}

const fold = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/**
 * Null while there is nothing to look for yet (blank, or only the # of a number).
 *
 * A number must match whole. If #0410 came up for "41" after #0041 was billed, the wrong customer
 * could be charged. Names match on any part. A name typed in Devanagari also finds its Latin
 * spelling, and the other way round.
 */
export function parseQueueSearch(text: string): QueueSearch | null {
  const query = fold(text);
  if (!query || query === "#") return null;

  const digits = /^#? ?(\d+)$/.exec(transliterate(query));
  if (digits) {
    const orderNumber = Number(digits[1]);
    return { orderNumber, matches: (order) => order.orderNumber === orderNumber };
  }

  const sound = phoneticKey(text);
  return {
    orderNumber: null,
    matches: ({ createdByName: name }) => fold(name).includes(query) || (sound !== "" && hasDevanagari(text) !== hasDevanagari(name) && phoneticKey(name).includes(sound)),
  };
}
