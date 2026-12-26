// What counts as hearing something. Shared by the meter, the microphone check and the server's
// silence rule, so the check never says "fine" about a recording the server would call silent.

/** Loudest short window (RMS, 0..1) below this is room noise: the turn is answered without a paid call. */
export const SILENT_RMS = 0.004;
/** Comfortably above room noise. A judgement, not a Sarvam limit: revisit it with real phones. */
export const CLEAR_RMS = 0.02;
/** A bump on the phone is shorter than this; a spoken word is not. */
const LONG_ENOUGH = 0.25;

/** Meter height 0..1 for an RMS value: −55 dB and below is flat, −10 dB and above is full. */
export function meterLevel(rms: number): number {
  const db = 20 * Math.log10(rms || 1e-6);
  return Math.min(1, Math.max(0, (db + 55) / 45));
}

export type MicVerdict = "silent" | "faint" | "clear";

/** Adds up how long the sound was audible. Holds two totals and nothing that could be played back. */
export class MicTally {
  private at = 0;
  private audible = 0;
  private clear = 0;

  /** `level` from the meter, `seconds` since the check began. */
  add(level: number, seconds: number) {
    const span = Math.max(0, seconds - this.at);
    this.at = seconds;
    if (level >= meterLevel(SILENT_RMS)) this.audible += span;
    if (level >= meterLevel(CLEAR_RMS)) this.clear += span;
  }
  get verdict(): MicVerdict {
    return this.clear >= LONG_ENOUGH ? "clear" : this.audible >= LONG_ENOUGH ? "faint" : "silent";
  }
}
