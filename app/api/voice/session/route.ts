import { route } from "@/lib/server/http";
import { voiceSessionSchema } from "@/lib/validation/schemas";
import { createVoiceSession } from "@/lib/server/services/voice";

/** Mints a short-lived Bolna web-call session bound to this user and draft. */
export const POST = route({ auth: "member", schema: voiceSessionSchema, perMinute: 10 }, async ({ auth, body }) => createVoiceSession(auth, body));
