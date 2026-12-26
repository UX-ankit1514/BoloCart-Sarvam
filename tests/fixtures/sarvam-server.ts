// Local stand-in for api.sarvam.ai. It checks requests against the documented contract and answers
// from a script, so tests exercise BoloCart's real HTTP client without a key, a cost or a network.
// It does NOT recognize speech or understand language: a pass here says nothing about Sarvam quality.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { pathToFileURL } from "node:url";
import type { Proposal } from "@/lib/domain/voice-interpretation";

/** 0.6 s of tone as the streaming endpoint sends it: raw 16-bit PCM at 24 kHz. */
const TONE = Buffer.alloc(24_000 * 2 * 0.6);
for (let i = 0; i < TONE.length / 2; i++) TONE.writeInt16LE(Math.round(Math.sin((i / 24_000) * 2 * Math.PI * 520) * 6_000), i * 2);

interface Fault {
  status?: number;
  code?: string;
  delayMs?: number;
  /** Answer 200 with this instead of the scripted reply. */
  raw?: string;
}
export interface ScriptedTurn {
  transcript: string;
  language?: string;
  actions?: Partial<Proposal>[];
  cutOff?: string;
  /** The last word runs into the end of the recording. */
  endsAtCut?: boolean;
  stt?: Fault;
  llm?: Fault;
}
export interface LoggedCall {
  path: string;
  fields: Record<string, unknown>;
}

const LANGUAGES = ["unknown", "hi-IN", "bn-IN", "kn-IN", "ml-IN", "mr-IN", "od-IN", "pa-IN", "ta-IN", "te-IN", "en-IN", "gu-IN", "as-IN", "ur-IN", "ne-IN", "kok-IN", "ks-IN", "sd-IN", "sa-IN", "sat-IN", "mni-IN", "brx-IN", "mai-IN", "doi-IN"];
const TTS_LANGUAGES = ["bn-IN", "en-IN", "gu-IN", "hi-IN", "kn-IN", "ml-IN", "mr-IN", "od-IN", "pa-IN", "ta-IN", "te-IN"];
const PROPOSAL: Proposal = { op: "add", said: null, products: [], line: null, option: null, quantity: null, unit: null, pack_value: null, pack_unit: null, price_rupees: null, price_kind: null };

export class SarvamFixture {
  queue: ScriptedTurn[] = [];
  calls: LoggedCall[] = [];
  tts: Fault = {};
  /** Runs while the model is "thinking": lets a test edit the draft mid-turn. */
  whileInterpreting: (() => Promise<void>) | null = null;
  private current: ScriptedTurn | null = null;
  private server = createServer((req, res) => void this.handle(req, res).catch(() => this.fail(res, 500, "internal_server_error", "fixture crashed")));

  async start(port = 0): Promise<string> {
    await new Promise<void>((resolve) => this.server.listen(port, "127.0.0.1", resolve));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }
  stop = () => new Promise<void>((resolve) => {
    this.server.closeAllConnections();
    this.server.close(() => resolve());
  });
  reset() {
    this.queue = [];
    this.calls = [];
    this.tts = {};
    this.whileInterpreting = null;
    this.current = null;
  }
  count = (path: string) => this.calls.filter((c) => c.path === path).length;

  private send(res: ServerResponse, status: number, body: unknown) {
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  }
  private fail(res: ServerResponse, status: number, code: string, message: string) {
    this.send(res, status, { error: { message, code, request_id: "fixture" } });
  }
  /** Returns true when the scripted fault already answered the request. */
  private async fault(res: ServerResponse, f: Fault | undefined): Promise<boolean> {
    if (f?.delayMs) await new Promise((r) => setTimeout(r, f.delayMs));
    if (f?.status) this.fail(res, f.status, f.code ?? "internal_server_error", "scripted failure");
    return Boolean(f?.status);
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const path = (req.url ?? "").split("?")[0];
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks);
    if (path === "/__fixture/queue") {
      this.queue.push(...(JSON.parse(body.toString()) as ScriptedTurn[]));
      return this.send(res, 200, { queued: this.queue.length });
    }
    if (path === "/__fixture/calls") return this.send(res, 200, this.calls);
    if (path === "/__fixture/reset") {
      this.reset();
      return this.send(res, 200, {});
    }
    if (!req.headers["api-subscription-key"]) return this.fail(res, 403, "invalid_api_key_error", "Missing key");
    const bad = (message: string) => this.fail(res, 400, "invalid_request_error", message);

    if (path === "/speech-to-text") {
      const form = await new Response(body, { headers: { "content-type": req.headers["content-type"] ?? "" } }).formData();
      const file = form.get("file");
      const text = (k: string) => (typeof form.get(k) === "string" ? (form.get(k) as string) : null);
      this.calls.push({ path, fields: { model: text("model"), mode: text("mode"), language_code: text("language_code"), keyterms: JSON.parse(text("keyterms") ?? "[]"), bytes: file instanceof Blob ? file.size : 0 } });
      if (!(file instanceof Blob)) return bad("file is required");
      if (text("model") !== "saaras:v4") return bad("model");
      if (text("mode") !== "codemix") return bad("mode");
      if (!LANGUAGES.includes(text("language_code") ?? "")) return bad("language_code");
      const terms = JSON.parse(text("keyterms") ?? "[]") as string[];
      if (terms.length > 50 || terms.some((t) => t.length > 64)) return bad("keyterms");
      const seconds = (file.size - 44) / 32_000;
      if (seconds > 30) return bad("Audio duration exceeds the maximum limit of 30 seconds");
      if (this.queue.length) this.current = this.queue.shift()!;
      const turn = this.current;
      if (!turn) return bad("Fixture has no scripted turn");
      if (await this.fault(res, turn.stt)) return;
      const words = turn.transcript.split(/\s+/).filter(Boolean);
      const speechEnd = turn.endsAtCut ? seconds - 0.05 : Math.max(0.1, seconds - 1);
      return this.send(res, 200, {
        request_id: "fixture",
        transcript: turn.transcript,
        language_code: text("language_code") === "unknown" ? turn.language ?? "hi-IN" : text("language_code"),
        words: words.map((w, i) => ({ text: w, start: (speechEnd * i) / words.length, end: (speechEnd * (i + 1)) / words.length })),
      });
    }

    if (path === "/v2/chat/completions") {
      const json = JSON.parse(body.toString());
      const prompt = String(json.messages?.at(-1)?.content ?? "");
      this.calls.push({ path, fields: { model: json.model, max_tokens: json.max_tokens, prompt, response_format: json.response_format?.type } });
      if (!["sarvam-105b", "sarvam-105b-conversations"].includes(json.model)) return this.fail(res, 404, "not_found_error", "model");
      if (!json.max_tokens || json.response_format?.json_schema?.strict !== true) return bad("max_tokens and strict json_schema expected");
      const turn = this.current!;
      if (this.whileInterpreting) await this.whileInterpreting();
      if (await this.fault(res, turn.llm)) return;
      // Scripts name products as "@Rice"; the catalog key depends on the prompt, as it does for the real model.
      const keyOf = (name: string) => (name.startsWith("@") ? (prompt.split("\n").find((l) => l.split(" | ")[1]?.replace(/ \(.*/, "") === name.slice(1))?.split(" | ")[0] ?? "c9999") : name);
      const content = turn.llm?.raw ?? JSON.stringify({ actions: (turn.actions ?? []).map((a) => ({ ...PROPOSAL, ...a, products: (a.products ?? []).map(keyOf) })), cut_off: Boolean(turn.cutOff), cut_off_text: turn.cutOff ?? null });
      return this.send(res, 200, { choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }], usage: { prompt_tokens: 900, completion_tokens: 80 } });
    }

    if (path === "/text-to-speech/stream") {
      const json = JSON.parse(body.toString());
      this.calls.push({ path, fields: json });
      if (json.model !== "bulbul:v4-flash") return bad("model");
      if (!TTS_LANGUAGES.includes(json.language_code)) return bad("language_code");
      if (!/^[a-z]+_(hi|en|enhi|bn|gu|kn|ml|mr|or|pa|ta|te)_[a-z_]+$/.test(json.speaker ?? "")) return bad("speaker");
      if (!json.text || json.text.length > 2500) return bad("text");
      if (await this.fault(res, this.tts)) return;
      if (json.output_audio_codec !== "linear16" || json.speech_sample_rate !== 24_000) return bad("codec");
      // Odd chunk sizes on purpose: samples are split across network reads in real life too.
      res.writeHead(200, { "content-type": "audio/l16" });
      for (let at = 0; at < TONE.length; at += 4_097) res.write(TONE.subarray(at, at + 4_097));
      return void res.end();
    }
    return this.fail(res, 404, "not_found_error", path);
  }
}

/** 16 kHz mono 16-bit WAV with a tone (or silence), as the browser recorder produces. */
export function testWav(seconds = 2, opts: { silent?: boolean; rate?: number; channels?: number; amplitude?: number } = {}): Uint8Array<ArrayBuffer> {
  const rate = opts.rate ?? 16_000;
  const samples = Math.round(seconds * rate);
  const view = new DataView(new ArrayBuffer(44 + samples * 2));
  const tag = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  tag(0, "RIFF"); view.setUint32(4, 36 + samples * 2, true); tag(8, "WAVE"); tag(12, "fmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, opts.channels ?? 1, true); view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); tag(36, "data"); view.setUint32(40, samples * 2, true);
  if (!opts.silent) for (let i = 0; i < samples; i++) view.setInt16(44 + i * 2, Math.sin((i / rate) * 2 * Math.PI * 220) * (opts.amplitude ?? 8_000), true);
  return new Uint8Array(view.buffer);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void new SarvamFixture().start(Number(process.env.SARVAM_FIXTURE_PORT ?? 4010)).then((url) => console.log(`Sarvam TEST FIXTURE on ${url} (scripted replies, not Sarvam)`));
}
