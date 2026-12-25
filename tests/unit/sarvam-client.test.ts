// Real HTTP client code against a local server that checks the documented request contract.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getPublicConfig, getServerConfig, resetServerConfig } from "@/lib/server/config";
import { readRecording } from "@/lib/server/sarvam/audio";
import { interpret } from "@/lib/server/sarvam/interpret";
import { SPEAKERS, streamSpeech } from "@/lib/server/sarvam/speak";
import { transcribe } from "@/lib/server/sarvam/transcribe";
import { buildVoiceContext } from "@/lib/domain/voice-interpretation";
import { DEMO_CATALOG } from "@/lib/domain/demo-catalog";
import { REPLY_STYLES } from "@/lib/domain/languages";
import { pcmPieces } from "@/lib/client/speaker";
import { SarvamFixture, testWav } from "../fixtures/sarvam-server";

const VARS = ["APP_MODE", "FIREBASE_PROJECT_ID", "VOICE_PROVIDER", "SARVAM_API_KEY", "SARVAM_API_BASE_URL", "SARVAM_CHAT_MODEL", "BOLNA_API_KEY", "BOLNA_AGENT_ID", "BOLNA_TOOL_AUTH_SECRET"];
const saved = Object.fromEntries(VARS.map((v) => [v, process.env[v]]));
function env(values: Record<string, string> = {}) {
  for (const v of VARS) delete process.env[v];
  Object.assign(process.env, values);
  resetServerConfig();
}
afterAll(() => {
  for (const v of VARS) if (saved[v] === undefined) delete process.env[v]; else process.env[v] = saved[v];
  resetServerConfig();
});

describe("voice provider is an explicit choice", () => {
  it("a key alone, or inherited Bolna settings, never start a paid provider", () => {
    env({ VOICE_PROVIDER: "auto", SARVAM_API_KEY: "sk", BOLNA_API_KEY: "x", BOLNA_AGENT_ID: "y", BOLNA_TOOL_AUTH_SECRET: "z".repeat(30) });
    const cfg = getServerConfig();
    expect(cfg.voice).toMatchObject({ provider: "browser", sarvam: null });
    expect(cfg.errors).toEqual([]);
    expect(cfg.notices.join()).toMatch(/SARVAM_API_KEY is set but unused[^]*BOLNA_\* settings are ignored/);
  });
  it.each([
    [{ VOICE_PROVIDER: "sarvam" }, /requires SARVAM_API_KEY/],
    [{ VOICE_PROVIDER: "bolna" }, /no longer supported/],
    [{ VOICE_PROVIDER: "gemini" }, /must be sarvam or browser/],
    [{ VOICE_PROVIDER: "sarvam", SARVAM_API_KEY: "sk", SARVAM_API_BASE_URL: "https://evil.example" }, /local test server/],
    [{ VOICE_PROVIDER: "sarvam", SARVAM_API_KEY: "sk", SARVAM_CHAT_MODEL: "gpt" }, /SARVAM_CHAT_MODEL/],
  ])("misconfiguration %j is an error, not a fallback", (values, message) => {
    env(values as unknown as Record<string, string>);
    expect(getServerConfig().errors.join()).toMatch(message);
    expect(getServerConfig().voice.sarvam).toBeNull();
  });
  it("live mode refuses the test server, and the browser config never carries the key", () => {
    env({ APP_MODE: "live", VOICE_PROVIDER: "sarvam", SARVAM_API_KEY: "secret-key", SARVAM_API_BASE_URL: "http://127.0.0.1:4010" });
    expect(getServerConfig().errors.join()).toMatch(/local test server/);
    env({ VOICE_PROVIDER: "sarvam", SARVAM_API_KEY: "secret-key" });
    expect(getPublicConfig().voice).toEqual({ provider: "sarvam", fixture: false, maxRecordingSeconds: 25 });
    expect(JSON.stringify(getPublicConfig())).not.toContain("secret-key");
  });
});

describe("recordings", () => {
  it("accepts 16 kHz mono PCM and measures it", () => {
    expect(readRecording(testWav(2), 25)).toMatchObject({ seconds: 2, silent: false });
    expect(readRecording(testWav(2, { silent: true }), 25).silent).toBe(true);
  });
  it.each([
    ["not audio", new Uint8Array(500)],
    ["8 kHz", testWav(1, { rate: 8000 })],
    ["stereo", testWav(1, { channels: 2 })],
    ["truncated", testWav(1).slice(0, 9_000)],
    ["too long", testWav(29)],
  ])("rejects %s", (_name, bytes) => {
    expect(() => readRecording(bytes, 25)).toThrow(expect.objectContaining({ code: "AUDIO_INVALID" }));
  });
});

describe("streamed speech", () => {
  it("keeps every sample when the network splits them at odd bytes", async () => {
    const bytes = new Uint8Array(20_001).map((_, i) => i % 251);
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (let at = 0; at < bytes.length; at += 777) c.enqueue(bytes.slice(at, at + 777));
        c.close();
      },
    });
    const kept: Float32Array<ArrayBuffer>[] = [];
    const out: number[] = [];
    for await (const piece of pcmPieces(stream, kept)) out.push(...piece);
    const view = new DataView(bytes.buffer);
    expect(out).toHaveLength(10_000);
    expect(out.every((v, i) => v === view.getInt16(i * 2, true) / 32768)).toBe(true);
    expect(kept.reduce((n, p) => n + p.length, 0)).toBe(10_000);
  });
});

describe("Sarvam requests", () => {
  const fixture = new SarvamFixture();
  let url: string;
  beforeAll(async () => void (url = await fixture.start()));
  afterAll(fixture.stop);
  beforeEach(() => env({ VOICE_PROVIDER: "sarvam", SARVAM_API_KEY: "test-key", SARVAM_API_BASE_URL: url }));
  afterEach(() => fixture.reset());
  const wav = () => readRecording(testWav(2), 25);
  const listen = () => transcribe(wav(), { language: "unknown", keyterms: ["Maggi"] });

  it("Saaras v4: codemix, word timing and keyterms", async () => {
    fixture.queue = [{ transcript: "दो packet Maggi", language: "hi-IN" }];
    expect(await listen()).toMatchObject({ text: "दो packet Maggi", languageCode: "hi-IN" });
    expect(fixture.calls[0].fields).toMatchObject({ model: "saaras:v4", mode: "codemix", language_code: "unknown", keyterms: ["Maggi"] });
  });
  it("reports speech that runs into the end of the clip", async () => {
    fixture.queue = [{ transcript: "दो packet", endsAtCut: true }];
    expect((await listen()).trailingSilence).toBeLessThan(0.1);
  });
  it("105B: strict schema, bounded tokens, conversations model on V2", async () => {
    fixture.queue = [{ transcript: "Maggi", actions: [{ said: "Maggi", quantity: 1 }] }];
    await listen();
    const out = await interpret("Maggi", buildVoiceContext("order", [], DEMO_CATALOG, "Maggi"));
    expect(out.interpretation?.actions[0]).toMatchObject({ op: "add", said: "Maggi" });
    expect(fixture.calls[1].fields).toMatchObject({ model: "sarvam-105b-conversations", max_tokens: 1500, response_format: "json_schema" });
  });
  it.each(["{not json", JSON.stringify({ actions: [{ op: "finalize" }], cut_off: false, cut_off_text: null })])("105B: unusable output %s yields nothing", async (raw) => {
    fixture.queue = [{ transcript: "Maggi", llm: { raw } }];
    await listen();
    expect((await interpret("Maggi", buildVoiceContext("order", [], DEMO_CATALOG, "Maggi"))).interpretation).toBeNull();
  });
  it("Bulbul v4 Flash is requested explicitly with a persona for every reply language", async () => {
    for (const style of REPLY_STYLES) expect((await new Response(await streamSpeech("120", style)).arrayBuffer()).byteLength).toBe(28_800);
    expect(fixture.calls.every((c) => c.fields.model === "bulbul:v4-flash")).toBe(true);
    expect(fixture.calls.map((c) => c.fields.speaker)).toEqual(REPLY_STYLES.map((s) => SPEAKERS[s]));
    expect(fixture.calls.find((c) => c.fields.speaker === SPEAKERS.od)?.fields.language_code).toBe("od-IN");
  });
  it.each([
    [402, "insufficient_quota_error", "VOICE_QUOTA", 1],
    [429, "seat_budget_exhausted_error", "VOICE_QUOTA", 1],
    [403, "invalid_api_key_error", "VOICE_UNAVAILABLE", 1],
    [400, "invalid_request_error", "VOICE_UNAVAILABLE", 1],
    [429, "rate_limit_exceeded_error", "VOICE_BUSY", 2],
    [503, "model_overloaded", "VOICE_BUSY", 2],
    [500, "internal_server_error", "VOICE_BUSY", 1],
  ])("HTTP %i %s → %s after %i attempt(s)", async (status, code, expected, attempts) => {
    fixture.queue = [{ transcript: "x", stt: { status, code } }];
    await expect(listen()).rejects.toMatchObject({ code: expected });
    expect(fixture.count("/speech-to-text")).toBe(attempts);
  });
  it("an unreachable service is reported, not thrown raw", async () => {
    env({ VOICE_PROVIDER: "sarvam", SARVAM_API_KEY: "k", SARVAM_API_BASE_URL: "http://127.0.0.1:1" });
    await expect(listen()).rejects.toMatchObject({ code: "VOICE_BUSY" });
  });
});
