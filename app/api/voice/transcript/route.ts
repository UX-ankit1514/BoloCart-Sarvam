import { route } from "@/lib/server/http";
import { voiceTranscriptSchema } from "@/lib/validation/schemas";
import { processTranscript } from "@/lib/server/services/voice";

/** Demo voice + typed commands: browser transcript → rule-based parser (no AI) → validated actions. */
export const POST = route({ auth: "member", schema: voiceTranscriptSchema, perMinute: 60 }, async ({ auth, body }) => processTranscript(auth, body));
