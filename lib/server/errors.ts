// Stable error codes → HTTP status. Messages are safe for users; never include secrets.
export type ErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NO_STORE"
  | "NOT_FOUND"
  | "VALIDATION_FAILED"
  | "PAYLOAD_TOO_LARGE"
  | "REVISION_CONFLICT"
  | "INVALID_STATE"
  | "INSUFFICIENT_STOCK"
  | "STALE_PRICE"
  | "UNRESOLVED_ITEMS"
  | "OVERRIDE_PENDING"
  | "UNUSUAL_QUANTITY"
  | "EMPTY_ORDER"
  | "IDEMPOTENCY_MISMATCH"
  | "ALREADY_MEMBER"
  | "INVITE_INVALID"
  | "INVITE_EXPIRED"
  | "INVITE_USED"
  | "INVITE_REVOKED"
  | "RATE_LIMITED"
  | "VOICE_UNAVAILABLE"
  | "VOICE_BUSY"
  | "VOICE_TIMEOUT"
  | "VOICE_QUOTA"
  | "VOICE_IN_PROGRESS"
  | "VOICE_CANCELLED"
  | "AUDIO_INVALID"
  | "CONFIG_ERROR"
  | "INTERNAL";

const STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NO_STORE: 403,
  NOT_FOUND: 404,
  VALIDATION_FAILED: 422,
  PAYLOAD_TOO_LARGE: 413,
  REVISION_CONFLICT: 409,
  INVALID_STATE: 409,
  INSUFFICIENT_STOCK: 409,
  STALE_PRICE: 409,
  UNRESOLVED_ITEMS: 409,
  OVERRIDE_PENDING: 409,
  UNUSUAL_QUANTITY: 409,
  EMPTY_ORDER: 409,
  IDEMPOTENCY_MISMATCH: 409,
  ALREADY_MEMBER: 409,
  INVITE_INVALID: 404,
  INVITE_EXPIRED: 410,
  INVITE_USED: 410,
  INVITE_REVOKED: 410,
  RATE_LIMITED: 429,
  VOICE_UNAVAILABLE: 503,
  VOICE_BUSY: 503,
  VOICE_TIMEOUT: 504,
  VOICE_QUOTA: 503,
  VOICE_IN_PROGRESS: 409,
  VOICE_CANCELLED: 409,
  AUDIO_INVALID: 422,
  CONFIG_ERROR: 503,
  INTERNAL: 500,
};

export class AppError extends Error {
  readonly status: number;
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.status = STATUS[code];
  }
}

export const notFound = (what = "Resource") => new AppError("NOT_FOUND", `${what} not found`);
export const forbidden = (message = "You do not have permission to do this") => new AppError("FORBIDDEN", message);
