// The browser records 16 kHz mono 16-bit WAV. Checking it here (not trusting the client) bounds
// what a turn can cost and keeps this endpoint from becoming a general transcription proxy.
import { SILENT_RMS } from "@/lib/domain/mic-level";
import { AppError } from "../errors";

export const SAMPLE_RATE = 16_000;
export const wavBytes = (seconds: number) => 44 + Math.ceil(seconds * SAMPLE_RATE * 2);

export interface Recording {
  bytes: Uint8Array<ArrayBuffer>;
  seconds: number;
  /** True when nothing louder than room noise was recorded. */
  silent: boolean;
}

const invalid = () => new AppError("AUDIO_INVALID", "That recording couldn't be read. Please record it again.");

export function readRecording(bytes: Uint8Array<ArrayBuffer>, maxSeconds: number): Recording {
  if (bytes.byteLength < 44) throw invalid();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE" || tag(12) !== "fmt " || tag(36) !== "data") throw invalid();
  const pcm = view.getUint32(16, true) === 16 && view.getUint16(20, true) === 1;
  if (!pcm || view.getUint16(22, true) !== 1 || view.getUint32(24, true) !== SAMPLE_RATE || view.getUint16(34, true) !== 16) throw invalid();
  const dataBytes = view.getUint32(40, true);
  if (dataBytes !== bytes.byteLength - 44 || dataBytes % 2 !== 0) throw invalid();
  const samples = dataBytes / 2;
  const seconds = samples / SAMPLE_RATE;
  if (seconds > maxSeconds + 1) throw new AppError("AUDIO_INVALID", `Recordings can be up to ${maxSeconds} seconds. Say the rest in another turn.`);

  // Loudest 50 ms window decides silence, so a short word in a long pause still counts.
  const window = SAMPLE_RATE / 20;
  let loudest = 0;
  for (let start = 0; start < samples; start += window) {
    let sum = 0;
    const end = Math.min(samples, start + window);
    for (let i = start; i < end; i++) {
      const v = view.getInt16(44 + i * 2, true) / 32768;
      sum += v * v;
    }
    loudest = Math.max(loudest, Math.sqrt(sum / (end - start)));
  }
  return { bytes, seconds, silent: seconds < 0.3 || loudest < SILENT_RMS };
}
