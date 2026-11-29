export function timeAgo(ms: number | null | undefined, now = Date.now()): string {
  if (!ms) return "";
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return `${d} d ago`;
}

export function istGreeting(date = new Date()): string {
  const hour = Number(new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false }).format(date));
  if (hour < 12) return "Good morning!";
  if (hour < 17) return "Good afternoon!";
  return "Good evening!";
}

export function istDateKey(date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

export function formatDateTime(ms: number): string {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" }).format(new Date(ms));
}

export function orderNo(n: number | undefined): string {
  return `#${String(n ?? 0).padStart(4, "0")}`;
}

/** Convert Firestore Timestamps (client SDK) to millis recursively. */
export function plain<T>(value: unknown): T {
  if (value && typeof value === "object") {
    const v = value as { toMillis?: () => number };
    if (typeof v.toMillis === "function") return v.toMillis() as T;
    if (Array.isArray(value)) return value.map((x) => plain(x)) as T;
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(value)) out[k] = plain(x);
    return out as T;
  }
  return value as T;
}
