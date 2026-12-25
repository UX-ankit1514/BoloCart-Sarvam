"use client";
// Everything the mic does, for both providers, behind one small interface.
//  • sarvam:  tap → record → tap → one request → validated edit → short spoken reply
//  • browser: the free demo voice (Web Speech API → rule-based parser, no AI)
// A turn has one id for its whole life. If the connection drops we ask what happened to that id
// before doing anything else, so a list can't be added twice.
import { useCallback, useEffect, useRef, useState } from "react";
import { useConfig } from "@/components/providers";
import { api, ApiError, apiStream } from "@/lib/client/api";
import { newId } from "@/lib/client/ids";
import { MicRecorder, recordingSupported, type Recording } from "@/lib/client/recorder";
import { pcmPieces, Speaker } from "@/lib/client/speaker";
import { useVoicePrefs, type VoicePrefs } from "@/lib/client/voice-prefs";
import type { TurnResponse } from "@/lib/server/services/voice-turns";

export type VoicePhase = "idle" | "starting" | "recording" | "working";
export interface VoiceProblem {
  message: string;
  /** What was recognized, so it can be fixed as text. */
  heard?: string;
  /** The recording is still in memory and can be sent again without repeating it. */
  canResend: boolean;
}
export interface VoiceTarget {
  kind: "order" | "receipt";
  /** Creates the draft if needed and returns the version on screen. */
  prepare: () => Promise<{ id: string; revision: number }>;
  onResult: (turn: TurnResponse) => void;
  /** Demo voice only: recognized text for the rule-based parser. */
  onTranscript: (text: string) => Promise<void>;
}

export interface Voice {
  phase: VoicePhase;
  problem: VoiceProblem | null;
  /** Words recognized so far (demo voice only; Sarvam answers after Stop). */
  interim: string;
  secondsLeft: number;
  speaking: boolean;
  canReplay: boolean;
  supported: boolean;
  prefs: VoicePrefs;
  setPrefs: (patch: Partial<VoicePrefs>) => void;
  start: () => void;
  stop: () => void;
  cancel: () => void;
  resend: () => void;
  replay: () => void;
  hush: () => void;
  clearProblem: () => void;
  /** Real microphone level, delivered outside React so the meter never re-renders the cart. */
  onLevel: (listener: ((level: number) => void) | null) => void;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
}
function speechRecognition(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<"SpeechRecognition" | "webkitSpeechRecognition", (new () => SpeechRecognitionLike) | undefined>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const BLOCKED = "The microphone is blocked. Allow it in your browser's site settings, or type the order.";
/** The first audio normally arrives in about half a second. */
const LATE_REPLY_MS = 5_000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function useVoice(target: VoiceTarget): Voice {
  const cfg = useConfig().voice;
  const { prefs, update } = useVoicePrefs();
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const [problem, setProblem] = useState<VoiceProblem | null>(null);
  const [interim, setInterim] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(cfg.maxRecordingSeconds);
  const [speaking, setSpeaking] = useState(false);
  const [replyTurn, setReplyTurn] = useState<string | null>(null);

  const targetRef = useRef(target);
  const prefsRef = useRef(prefs);
  useEffect(() => {
    targetRef.current = target;
    prefsRef.current = prefs;
  });
  const alive = useRef(true);
  const busy = useRef(false);
  const recorder = useRef<MicRecorder | null>(null);
  const attempts = useRef(0);
  const recognizer = useRef<SpeechRecognitionLike | null>(null);
  const speaker = useRef<Speaker | null>(null);
  const activeTurn = useRef<string | null>(null);
  /** Kept for "Send again". `turnId` is set when we don't know whether the first attempt arrived. */
  const lastRecording = useRef<{ recording: Recording; turnId: string | null } | null>(null);
  const speakingTurn = useRef<string | null>(null);
  const lastReply = useRef<string | null>(null);
  const clip = useRef<{ turnId: string; pieces: Float32Array<ArrayBuffer>[] } | null>(null);
  const levelListener = useRef<((level: number) => void) | null>(null);

  const settle = useCallback((next: VoiceProblem | null = null) => {
    busy.current = false;
    if (!alive.current) return;
    setPhase("idle");
    setInterim("");
    setProblem(next);
  }, []);

  // ── spoken replies ──────────────────────────────────────────────────────
  const hush = useCallback(() => {
    speakingTurn.current = null; // also drops a reply that is still loading
    speaker.current?.stop();
    setSpeaking(false);
  }, []);

  const speak = useCallback(async (turnId: string, asked = false) => {
    const wanted = () => alive.current && !busy.current && speakingTurn.current === turnId;
    const started = Date.now();
    speakingTurn.current = turnId;
    try {
      setSpeaking(true);
      if (clip.current?.turnId === turnId) return await speaker.current?.play(clip.current.pieces);
      const stream = await apiStream(`/api/voice/turn/${turnId}/speech`, { method: "POST" });
      // Listening and tapping always win, and a reply that took too long would describe the past.
      if (!wanted() || (!asked && Date.now() - started > LATE_REPLY_MS)) return void stream.cancel().catch(() => undefined);
      const pieces: Float32Array<ArrayBuffer>[] = [];
      await speaker.current?.play(pcmPieces(stream, pieces));
      if (speakingTurn.current === turnId) clip.current = { turnId, pieces }; // complete: replays need no request
    } catch {
      /* The reply is on screen and the edit is saved; sound is a bonus. */
    } finally {
      if (alive.current && (speakingTurn.current === turnId || speakingTurn.current === null)) setSpeaking(false);
    }
  }, []);

  // ── one turn ────────────────────────────────────────────────────────────
  const deliver = useCallback(
    (turn: TurnResponse) => {
      lastRecording.current = null;
      settle(
        turn.status === "silence"
          ? { message: "I couldn't hear anything. Hold the phone closer and tap Speak again.", canResend: false }
          : turn.status === "nothing"
            ? { message: turn.reply.text, heard: turn.heard?.text, canResend: false }
            : null,
      );
      if (turn.status === "silence" || !alive.current) return;
      if (turn.status === "applied") targetRef.current.onResult(turn);
      lastReply.current = turn.reply.style ?? lastReply.current;
      setReplyTurn(turn.reply.style ? turn.turnId : null);
      if (turn.reply.style && !prefsRef.current.muted) void speak(turn.turnId);
    },
    [settle, speak],
  );

  const send = useCallback(
    async (recording: Recording, sameTurn: string | null = null) => {
      // An attempt that may have arrived is repeated under its own id, so it can only count once.
      const turnId = sameTurn ?? newId();
      let sent = Boolean(sameTurn);
      lastRecording.current = { recording, turnId: sameTurn };
      activeTurn.current = turnId;
      const current = () => alive.current && activeTurn.current === turnId;
      setPhase("working");
      const post = async ({ id, revision }: { id: string; revision: number }) => {
        const form = new FormData();
        const { input, reply } = prefsRef.current;
        for (const [k, v] of Object.entries({ turnId, target: targetRef.current.kind, targetId: id, expectedRevision: revision, input, reply, stoppedBy: recording.stoppedBy, ...(lastReply.current ? { previousReply: lastReply.current } : {}) })) form.set(k, String(v));
        form.set("audio", recording.wav, "turn.wav");
        return api<TurnResponse>("/api/voice/turn", { body: form });
      };
      try {
        let turn: TurnResponse;
        if (!navigator.onLine) throw new ApiError("NETWORK", "Offline", 0);
        const draft = await targetRef.current.prepare();
        sent = true;
        try {
          turn = await post(draft);
        } catch (err) {
          if (!(err instanceof ApiError && (err.isNetwork || err.code === "VOICE_IN_PROGRESS"))) throw err;
          turn = await reconcile(turnId, () => post(draft), current);
        }
        if (current()) deliver(turn);
      } catch (err) {
        if (!current()) return;
        const e = err instanceof ApiError ? err : null;
        const heard = typeof e?.details?.heard === "string" ? e.details.heard : undefined;
        const again = !e || e.isNetwork || ["VOICE_BUSY", "VOICE_TIMEOUT", "RATE_LIMITED", "INTERNAL"].includes(e.code);
        const unsure = !e || e.isNetwork || e.code === "VOICE_IN_PROGRESS";
        lastRecording.current = again || unsure ? { recording, turnId: sent && unsure ? turnId : null } : null;
        settle({
          message: !unsure
            ? e.message
            : sent
              ? "The connection dropped before the answer came back. Your recording is kept, and sending it again can't add it twice."
              : "No connection, so nothing was sent. Your recording is kept on this screen.",
          heard,
          canResend: again || unsure,
        });
      }
    },
    [deliver, settle],
  );

  const startRecording = useCallback(async () => {
    const attempt = ++attempts.current;
    try {
      const opened = await MicRecorder.start({
        maxSeconds: cfg.maxRecordingSeconds,
        onLevel: (level, seconds) => {
          levelListener.current?.(level);
          setSecondsLeft(Math.max(0, Math.ceil(cfg.maxRecordingSeconds - seconds)));
        },
        onEnd: (recording) => {
          if (attempt !== attempts.current) return; // an abandoned permission prompt
          recorder.current = null;
          if (!recording) return settle();
          if (recording.seconds < 0.5) return settle({ message: "That was too short. Tap Speak, say the items, then tap Stop.", canResend: false });
          void send(recording);
        },
      });
      if (!alive.current || !busy.current || attempt !== attempts.current) return opened.cancel(); // left or cancelled during the permission prompt
      recorder.current = opened;
      setPhase("recording");
      void targetRef.current.prepare().catch(() => undefined); // have the draft ready by the time they stop
    } catch (err) {
      if (attempt !== attempts.current) return;
      const name = err instanceof DOMException ? err.name : "";
      settle({
        message: name === "NotAllowedError" || name === "SecurityError" ? BLOCKED : name === "NotFoundError" ? "No microphone was found. Type the order or add items manually." : "The microphone couldn't start. Close other apps using it and try again.",
        canResend: false,
      });
    }
  }, [cfg.maxRecordingSeconds, send, settle]);

  const startDemo = useCallback(() => {
    const SR = speechRecognition();
    if (!SR) return settle({ message: "This browser has no speech recognition. Type the order or add items manually.", canResend: false });
    const rec = new SR();
    rec.lang = prefsRef.current.input === "hi" ? "hi-IN" : "en-IN";
    rec.interimResults = true;
    rec.continuous = true; // a pause between items must not end the order
    let text = "";
    let error: string | null = null;
    const timer = setTimeout(() => rec.stop(), cfg.maxRecordingSeconds * 1000);
    const started = Date.now();
    const tick = setInterval(() => setSecondsLeft(Math.max(0, Math.ceil(cfg.maxRecordingSeconds - (Date.now() - started) / 1000))), 500);
    rec.onstart = () => setPhase("recording");
    rec.onresult = (e) => {
      let partial = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) text += `${e.results[i][0].transcript} `;
        else partial += e.results[i][0].transcript;
      }
      setInterim((text + partial).trim());
    };
    rec.onerror = (e) => (error = e.error);
    rec.onend = () => {
      clearTimeout(timer);
      clearInterval(tick);
      recognizer.current = null;
      if (!busy.current) return; // cancelled
      if (error === "not-allowed" || error === "service-not-allowed") return settle({ message: BLOCKED, canResend: false });
      if (!text.trim()) return settle({ message: error && error !== "no-speech" ? "Speech recognition stopped. Try again or type the order." : "I couldn't hear anything. Tap Speak and try again.", canResend: false });
      setPhase("working");
      targetRef.current.onTranscript(text.trim()).then(() => settle(), () => settle({ message: "That couldn't be added. Fix it as text or try again.", heard: text.trim(), canResend: false }));
    };
    recognizer.current = rec;
    rec.start();
  }, [cfg.maxRecordingSeconds, settle]);

  const start = useCallback(() => {
    if (busy.current) return;
    busy.current = true;
    activeTurn.current = null;
    speaker.current ??= new Speaker();
    hush(); // never record our own reply
    setProblem(null);
    setReplyTurn(null);
    setSecondsLeft(cfg.maxRecordingSeconds);
    setPhase("starting");
    if (cfg.provider === "sarvam") {
      if (!prefsRef.current.muted) speaker.current.unlock();
      void startRecording();
    } else startDemo();
  }, [cfg.maxRecordingSeconds, cfg.provider, hush, startDemo, startRecording]);

  const stop = useCallback(() => {
    recorder.current?.stop();
    recognizer.current?.stop();
  }, []);

  const cancel = useCallback(() => {
    const turnId = activeTurn.current;
    lastRecording.current = null;
    busy.current = false;
    recognizer.current?.abort();
    if (recorder.current) return recorder.current.cancel();
    activeTurn.current = null;
    settle();
    if (!turnId) return;
    // Too late to cancel? Then the edit is real, so show it (with Undo) instead of hiding it.
    void api<{ cancelled: boolean }>(`/api/voice/turn/${turnId}`, { method: "DELETE" })
      .then(async (r) => {
        if (r.cancelled) return;
        const turn = await api<TurnResponse>(`/api/voice/turn/${turnId}`);
        if (alive.current && !busy.current) targetRef.current.onResult(turn);
      })
      .catch(() => undefined);
  }, [settle]);

  const resend = useCallback(() => {
    const kept = lastRecording.current;
    if (!kept || busy.current) return;
    busy.current = true;
    setProblem(null);
    void send(kept.recording, kept.turnId);
  }, [send]);

  const replay = useCallback(() => {
    if (!replyTurn || busy.current) return;
    speaker.current ??= new Speaker();
    speaker.current.unlock();
    void speak(replyTurn, true);
  }, [replyTurn, speak]);

  // Leaving the screen releases the mic, the speaker and any interest in late answers.
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      busy.current = false;
      activeTurn.current = null;
      recorder.current?.cancel();
      recognizer.current?.abort();
      speaker.current?.dispose();
      speaker.current = null;
      clip.current = null;
      lastRecording.current = null;
    };
  }, []);

  const clearProblem = useCallback(() => setProblem(null), []);
  const onLevel = useCallback<Voice["onLevel"]>((listener) => void (levelListener.current = listener), []);

  return {
    phase, problem, interim, secondsLeft, speaking, prefs, start, stop, cancel, resend, replay, hush, clearProblem, onLevel,
    canReplay: Boolean(replyTurn),
    supported: cfg.provider === "sarvam" ? recordingSupported() : Boolean(speechRecognition()),
    setPrefs: update,
  };
}

/** After a dropped connection: find out what happened to this turn before sending anything again. */
async function reconcile(turnId: string, post: () => Promise<TurnResponse>, wanted: () => boolean): Promise<TurnResponse> {
  const started = Date.now();
  let patience = 10_000; // no answer at all; a turn known to be running gets longer
  let resent = false;
  let last: unknown = new ApiError("NETWORK", "Offline", 0);
  for (let pause = 400; Date.now() - started < patience; pause = Math.min(3_000, pause * 2)) {
    await wait(pause);
    if (!wanted()) break;
    try {
      return await api<TurnResponse>(`/api/voice/turn/${turnId}`);
    } catch (err) {
      last = err;
      if (!(err instanceof ApiError)) throw err;
      if (err.code === "VOICE_IN_PROGRESS") patience = 50_000;
      if (err.isNetwork || err.code === "VOICE_IN_PROGRESS") continue;
      if (err.code !== "NOT_FOUND" || resent) throw err;
      resent = true; // the server never saw it: the same id is safe to send once more
      try {
        return await post();
      } catch (again) {
        last = again;
        if (!(again instanceof ApiError && (again.isNetwork || again.code === "VOICE_IN_PROGRESS"))) throw again;
      }
    }
  }
  throw last;
}
