import { route } from "@/lib/server/http";
import { speakVoiceTurn } from "@/lib/server/services/voice-turns";
import { idSchema } from "@/lib/validation/schemas";

/**
 * Spoken version of the reply already stored for this turn, streamed as 24 kHz 16-bit mono PCM.
 * Read-only: replaying never edits the draft.
 */
export const POST = route({ auth: "member", perMinute: 30 }, async ({ auth, params }) => {
  const audio = await speakVoiceTurn(auth, idSchema.parse(params.id));
  return new Response(audio, { headers: { "content-type": "application/octet-stream", "cache-control": "no-store", "x-accel-buffering": "no" } });
});
