"use client";
// Plays one spoken reply at a time, starting with the first piece that arrives instead of waiting
// for the whole clip. The server sends raw 16-bit PCM, which every browser can play the same way.
export const SPEECH_RATE = 24_000;
const PIECE = SPEECH_RATE / 8; // 125 ms

export class Speaker {
  private context: AudioContext | null = null;
  private sources = new Set<AudioBufferSourceNode>();
  private run = 0;
  private release: (() => void) | null = null;

  /** Browsers only allow sound after a tap, so open the output while handling one. */
  unlock() {
    this.context ??= new AudioContext();
    void this.context.resume().catch(() => undefined);
  }

  /** Resolves when playback ends or is interrupted; rejects when the browser refuses to play. */
  async play(pieces: AsyncIterable<Float32Array<ArrayBuffer>> | Iterable<Float32Array<ArrayBuffer>>): Promise<void> {
    this.stop();
    this.unlock();
    const run = this.run;
    const context = this.context!;
    await Promise.race([context.resume(), new Promise((r) => setTimeout(r, 400))]);
    if (context.state !== "running") throw new Error("sound is not allowed yet");
    let at = context.currentTime + 0.12; // a little slack so a slow network does not chop the first word
    for await (const samples of pieces) {
      if (run !== this.run) return;
      const buffer = context.createBuffer(1, samples.length, SPEECH_RATE);
      buffer.copyToChannel(samples, 0);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      source.onended = () => this.sources.delete(source);
      at = Math.max(at, context.currentTime + 0.02);
      source.start(at);
      at += buffer.duration;
      this.sources.add(source);
    }
    if (run !== this.run) return;
    await new Promise<void>((resolve) => {
      this.release = resolve;
      setTimeout(resolve, Math.max(0, (at - context.currentTime) * 1000));
    });
  }

  stop() {
    this.run++;
    for (const s of this.sources) s.stop();
    this.sources.clear();
    this.release?.();
    this.release = null;
  }

  dispose() {
    this.stop();
    void this.context?.close().catch(() => undefined);
    this.context = null;
  }
}

/** 16-bit little-endian PCM from the network → playable pieces, whatever the chunk boundaries are. */
export async function* pcmPieces(body: ReadableStream<Uint8Array>, keep: Float32Array<ArrayBuffer>[]): AsyncGenerator<Float32Array<ArrayBuffer>> {
  const reader = body.getReader();
  let rest = new Uint8Array(0);
  const decode = (bytes: Uint8Array) => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const out = new Float32Array(bytes.byteLength >> 1);
    for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 32768;
    keep.push(out);
    return out;
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (value) {
      const joined = new Uint8Array(rest.length + value.length);
      joined.set(rest);
      joined.set(value, rest.length);
      rest = joined;
      const whole = Math.floor(rest.length / (PIECE * 2)) * PIECE * 2;
      if (whole) {
        yield decode(rest.slice(0, whole));
        rest = rest.slice(whole);
      }
    }
    if (done) break;
  }
  if (rest.length > 1) yield decode(rest.slice(0, rest.length & ~1));
}
