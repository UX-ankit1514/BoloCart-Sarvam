// Integer-paise money helpers. Never use floating point for money.

/** Round a non-negative rational numerator/denominator half-up using BigInt. */
export function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= BigInt(0)) throw new Error("denominator must be positive");
  const negative = numerator < BigInt(0);
  const n = negative ? -numerator : numerator;
  const q = (n * BigInt(2) + denominator) / (denominator * BigInt(2));
  return negative ? -q : q;
}

export function toSafeNumber(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new Error("amount out of safe integer range");
  }
  return Number(value);
}

/** amount = round_half_up(a * b / c) for integers. */
export function mulDivRound(a: number, b: number, c: number): number {
  assertInt(a, "a");
  assertInt(b, "b");
  assertInt(c, "c");
  return toSafeNumber(divRoundHalfUp(BigInt(a) * BigInt(b), BigInt(c)));
}

export function assertInt(value: number, label = "value"): void {
  if (!Number.isSafeInteger(value)) throw new Error(`${label} must be a safe integer`);
}

/** Convert rupees (possibly fractional, from speech or input) to integer paise. */
export function rupeesToPaise(rupees: number): number {
  if (!Number.isFinite(rupees)) throw new Error("invalid rupee amount");
  return Math.round(rupees * 100);
}

const inrFormatter = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const inrFormatterFixed = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** ₹1,234 or ₹1,234.50 (drops .00). */
export function formatPaise(paise: number, opts: { fixed?: boolean } = {}): string {
  const negative = paise < 0;
  const abs = Math.abs(paise);
  const rupees = abs / 100;
  const body = opts.fixed || abs % 100 !== 0 ? inrFormatterFixed.format(rupees) : inrFormatter.format(rupees);
  return `${negative ? "−" : ""}₹${body}`;
}
