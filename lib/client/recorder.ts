"use client";
// Tap-to-start, tap-to-stop recording as 16 kHz mono 16-bit WAV: the same format on every browser,
// and one whose length the server can check. Audio stays in memory and is dropped after the turn.
import { meterLevel } from "@/lib/domain/mic-level";

const TARGET_RATE = 16_000;

export type StoppedBy = "user" | "limit" | "interrupted";
export interface Recording {
  wav: Blob;
  seconds: number;
  stoppedBy: StoppedBy;
}
interface Options {
  maxSeconds: number;
  /** False for the microphone check: levels are measured and every sample is dropped at once. */
  keepAudio?: boolean;
  /** Real input level 0..1, about 20 times a second, and seconds recorded so far. */
  onLevel: (level: number, seconds: number) => void;
  /** Fires once, however it ends. No recording when it was cancelled or no audio was kept. */
  onEnd: (recording: Recording | null, stoppedBy: StoppedBy | "cancelled") => void;
}

export function recordingSupported(): boolean {
  return typeof window !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia) && typeof AudioWorkletNode !== "undefined";
}

/** Why the microphone didn't open, from the browser's own error. */
export function micFailure(err: unknown): "blocked" | "missing" | "failed" {
  const name = err instanceof DOMException ? err.name : "";
  return name === "NotAllowedError" || name === "SecurityError" ? "blocked" : name === "NotFoundError" ? "missing" : "failed";
}

export class MicRecorder {
  private chunks: Float32Array[] = [];
  private frames = 0;
  private done = false;

  private constructor(
    private stream: MediaStream,
    private context: AudioContext,
    private opts: Options,
  ) {}

  /** Call from a tap. Rejects with the browser's DOMException when the mic is blocked or missing. */
  static async start(opts: Options): Promise<MicRecorder> {
    // Created before the first await so iOS counts it as part of the tap.
    const context = new AudioContext();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (err) {
      void context.close();
      throw err;
    }
    const rec = new MicRecorder(stream, context, opts);
    try {
      await context.audioWorklet.addModule("/recorder-worklet.js");
      await context.resume();
      const node = new AudioWorkletNode(context, "bolocart-recorder", { numberOfOutputs: 0, channelCount: 1, channelCountMode: "explicit" });
      node.port.onmessage = (e: MessageEvent<Float32Array>) => rec.push(e.data);
      context.createMediaStreamSource(stream).connect(node);
    } catch (err) {
      rec.release();
      throw err;
    }
    // A phone call, another app or a locked screen ends the recording but keeps what was said.
    stream.getAudioTracks()[0]?.addEventListener("ended", rec.interrupt);
    document.addEventListener("visibilitychange", rec.onHidden);
    return rec;
  }

  private push(chunk: Float32Array) {
    if (this.done) return;
    if (this.opts.keepAudio !== false) this.chunks.push(chunk);
    this.frames += chunk.length;
    let sum = 0;
    for (const v of chunk) sum += v * v;
    const seconds = this.frames / this.context.sampleRate;
    this.opts.onLevel(meterLevel(Math.sqrt(sum / chunk.length)), seconds);
    if (seconds >= this.opts.maxSeconds) void this.finish("limit");
  }

  private interrupt = () => void this.finish("interrupted");
  private onHidden = () => {
    if (document.visibilityState === "hidden") this.interrupt();
  };

  stop = () => void this.finish("user");
  cancel = () => {
    if (this.done) return;
    this.done = true;
    this.release();
    this.opts.onEnd(null, "cancelled");
  };

  private async finish(stoppedBy: StoppedBy) {
    if (this.done) return;
    this.done = true;
    const rate = this.context.sampleRate;
    this.release();
    if (this.opts.keepAudio === false) return this.opts.onEnd(null, stoppedBy);
    const seconds = this.frames / rate;
    const samples = await resample(join(this.chunks, this.frames), rate).catch(() => null);
    this.chunks = [];
    this.opts.onEnd(samples ? { wav: encodeWav(samples), seconds, stoppedBy } : null, stoppedBy);
  }

  private release() {
    document.removeEventListener("visibilitychange", this.onHidden);
    this.stream.getTracks().forEach((t) => {
      t.removeEventListener("ended", this.interrupt);
      t.stop(); // turns the browser's mic indicator off
    });
    if (this.context.state !== "closed") void this.context.close();
  }
}

function join(chunks: Float32Array[], frames: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(frames);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

async function resample(input: Float32Array<ArrayBuffer>, rate: number): Promise<Float32Array> {
  if (rate === TARGET_RATE || !input.length) return input;
  const offline = new OfflineAudioContext(1, Math.max(1, Math.round((input.length * TARGET_RATE) / rate)), TARGET_RATE);
  const buffer = offline.createBuffer(1, input.length, rate);
  buffer.copyToChannel(input, 0);
  const source = offline.createBufferSource();
  source.buffer = buffer;
  source.connect(offline.destination);
  source.start();
  return (await offline.startRendering()).getChannelData(0);
}

export function encodeWav(samples: Float32Array): Blob {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const tag = (at: number, text: string) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  tag(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, TARGET_RATE, true);
  view.setUint32(28, TARGET_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true);
  return new Blob([view.buffer], { type: "audio/wav" });
}
