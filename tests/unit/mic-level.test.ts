import { describe, expect, it } from "vitest";
import { CLEAR_RMS, meterLevel, MicTally, SILENT_RMS } from "@/lib/domain/mic-level";
import { readRecording } from "@/lib/server/sarvam/audio";
import { testWav } from "../fixtures/sarvam-server";

const CHUNK = 2048 / 48_000; // what the recorder worklet delivers on most phones

/** Plays loudness values (RMS) at the recorder's pace: [rms, seconds] pairs. */
function hear(...parts: [rms: number, seconds: number][]) {
  const tally = new MicTally();
  let at = 0;
  for (const [rms, seconds] of parts) for (let i = 0; i < Math.round(seconds / CHUNK); i++) tally.add(meterLevel(rms), (at += CHUNK));
  return tally.verdict;
}

describe("microphone check", () => {
  it("the meter is flat for silence, full for loud speech and rises in between", () => {
    expect(meterLevel(0)).toBe(0);
    expect(meterLevel(0.0017)).toBe(0);
    expect(meterLevel(0.4)).toBe(1);
    expect(meterLevel(SILENT_RMS)).toBeGreaterThan(0);
    expect(meterLevel(CLEAR_RMS)).toBeGreaterThan(meterLevel(SILENT_RMS));
  });

  it("tells silence, faint sound and clear sound apart", () => {
    expect(hear()).toBe("silent");
    expect(hear([0, 10])).toBe("silent");
    expect(hear([0.003, 10])).toBe("silent");
    expect(hear([0.008, 2])).toBe("faint");
    expect(hear([0.05, 1])).toBe("clear");
  });

  it("one short word in a long pause is enough, a bump on the phone is not", () => {
    expect(hear([0, 4], [0.06, 0.4], [0, 4])).toBe("clear");
    expect(hear([0, 4], [0.5, 0.09], [0, 4])).toBe("silent");
  });

  it("pauses between words add up, and a clear result is not lost afterwards", () => {
    expect(hear([0.05, 0.13], [0, 0.3], [0.05, 0.13], [0, 0.3], [0.05, 0.13])).toBe("clear");
    expect(hear([0.05, 1], [0, 8])).toBe("clear");
  });

  it("agrees with the server about what is silent", () => {
    for (const rms of [0.001, 0.0035, 0.0045, 0.01, 0.1]) {
      const { silent } = readRecording(testWav(1, { amplitude: rms * Math.SQRT2 * 32_768 }), 25);
      expect(hear([rms, 1]) === "silent", String(rms)).toBe(silent);
    }
  });
});
