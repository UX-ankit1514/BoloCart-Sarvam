// Saaras v4 speech recognition (REST, ≤ 30 s per request).
// https://docs.sarvam.ai/api-reference/speech-to-text/transcribe
import { z } from "zod";
import type { SpeechCode } from "@/lib/domain/languages";
import { AppError } from "../errors";
import { sarvamFetch } from "./client";
import type { Recording } from "./audio";

export const STT_MODEL = "saaras:v4";

const responseSchema = z.object({
  transcript: z.string().max(4_000),
  language_code: z.string().max(12).nullable().optional(),
  words: z.array(z.object({ end: z.number().nullable() })).max(2_000).nullable().optional(),
});

export interface Transcript {
  text: string;
  languageCode: string | null;
  /** Seconds between the last recognized word and the end of the clip; null when not timed. */
  trailingSilence: number | null;
}

export async function transcribe(rec: Recording, opts: { language: SpeechCode | "unknown"; keyterms: string[] }): Promise<Transcript> {
  const res = await sarvamFetch(
    "/speech-to-text",
    () => {
      const form = new FormData();
      form.set("file", new Blob([rec.bytes], { type: "audio/wav" }), "turn.wav");
      form.set("model", STT_MODEL);
      // English words stay in Latin script, Indic words in native script, numbers as digits.
      form.set("mode", "codemix");
      form.set("language_code", opts.language);
      form.set("timestamp_granularity", "word");
      if (opts.keyterms.length) form.set("keyterms", JSON.stringify(opts.keyterms));
      return { method: "POST", body: form };
    },
    { timeoutMs: 12_000 },
  );
  const parsed = responseSchema.safeParse(await res.json().catch(() => null));
  if (!parsed.success) throw new AppError("VOICE_BUSY", "The voice service sent an unreadable answer. Try again or type it.");
  const lastEnd = parsed.data.words?.map((w) => w.end).filter((e): e is number => e !== null).at(-1);
  return {
    text: parsed.data.transcript.trim().slice(0, 600),
    languageCode: parsed.data.language_code ?? (opts.language === "unknown" ? null : opts.language),
    trailingSilence: lastEnd === undefined ? null : Math.max(0, rec.seconds - lastEnd),
  };
}
