// Bulbul v4 Flash speech for a reply BoloCart composed itself, streamed as it is generated.
// Measured 25 Dec 2026 on short replies: first audio after 0.3–0.5 s, against 2–5 s for the whole
// clip over REST. https://docs.sarvam.ai/api-reference/text-to-speech/convert-stream
import { LANGUAGE_INFO, type ReplyStyle } from "@/lib/domain/languages";
import { AppError } from "../errors";
import { sarvamFetch } from "./client";

export const TTS_MODEL = "bulbul:v4-flash";

/**
 * Personas from the published v4 catalog, one per language. `enhi` = English and Hindi mixed.
 * Hindi, English and Hinglish share the name Simran, so switching mid-order does not switch the person.
 */
export const SPEAKERS: Record<ReplyStyle, string> = {
  hinglish: "simran_enhi_customer",
  en: "simran_en_customer",
  hi: "simran_hi_assistant",
  bn: "roopa_bn_conversational",
  gu: "pooja_gu_customer",
  kn: "sahana_kn_customer",
  ml: "sreejith_ml_customer",
  mr: "ishita_mr_conversational",
  od: "snigdha_or_customer",
  pa: "anand_pa_customer",
  ta: "nila_ta_customer",
  te: "bindu_te_customer",
};

/** Raw 16-bit little-endian mono PCM at 24 kHz (must match SPEECH_RATE in lib/client/speaker.ts). */
export async function streamSpeech(text: string, style: ReplyStyle): Promise<ReadableStream<Uint8Array>> {
  const res = await sarvamFetch(
    "/text-to-speech/stream",
    () => ({
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: TTS_MODEL,
        text: text.slice(0, 500),
        language_code: LANGUAGE_INFO[style].code,
        speaker: SPEAKERS[style],
        pace: 1.1,
        output_audio_codec: "linear16",
        speech_sample_rate: 24_000,
        enable_preprocessing: true,
      }),
    }),
    { timeoutMs: 20_000 }, // covers the whole stream, not only the first byte
  );
  if (!res.body || (res.headers.get("content-type") ?? "").includes("json")) throw new AppError("VOICE_BUSY", "The reply couldn't be spoken. It's on screen.");
  return res.body;
}
