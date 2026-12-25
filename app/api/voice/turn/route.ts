import { route } from "@/lib/server/http";
import { AppError } from "@/lib/server/errors";
import { wavBytes } from "@/lib/server/sarvam/audio";
import { runVoiceTurn } from "@/lib/server/services/voice-turns";
import { voiceTurnSchema } from "@/lib/validation/schemas";

/** Two provider calls with one bounded retry each, plus the write. */
export const maxDuration = 60;

/** One recorded turn (multipart: WAV + ids) → one validated edit of the speaker's own draft. */
export const POST = route({ auth: "member", schema: voiceTurnSchema, perMinute: 30, multipartMaxBytes: wavBytes(30) + 4_096 }, async ({ auth, body, form }) => {
  const file = form?.get("audio");
  if (!(file instanceof Blob)) throw new AppError("AUDIO_INVALID", "No recording was sent. Please record it again.");
  return runVoiceTurn(auth, body, new Uint8Array(await file.arrayBuffer()));
});
