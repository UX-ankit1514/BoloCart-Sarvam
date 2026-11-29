"use client";
// The central mic control. Two real voice paths:
//  • "browser": Web Speech API → transcript → server rule-based parser (demo, no AI)
//  • "bolna":   Bolna Web Call SDK → live agent → authorized backend tools
// The ring animation is driven only by real activity (SDK volume / speech events).
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Keyboard, Loader2, Mic, MicOff, Square } from "lucide-react";
import { useConfig } from "@/components/providers";
import { Button, cx, Segmented } from "@/components/ui";
import { api, ApiError } from "@/lib/client/api";

export type VoiceState = "ready" | "connecting" | "listening" | "processing" | "clarify" | "speaking" | "done" | "error" | "disconnected" | "denied";

const STATE_LABEL: Record<VoiceState, string> = {
  ready: "Tap the mic and speak the order",
  connecting: "Connecting…",
  listening: "Listening… tap to stop",
  processing: "Processing…",
  clarify: "Clarification needed — see the highlighted item",
  speaking: "Agent speaking…",
  done: "Done. Tap the mic to add more",
  error: "Voice failed. Try again or add items manually",
  disconnected: "Voice disconnected. Tap to reconnect",
  denied: "Microphone blocked. Allow it in browser settings, or type below",
};

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  onsoundstart: (() => void) | null;
}

function getSpeechRecognition(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export interface VoicePanelProps {
  target: "order" | "receipt";
  /** Creates the draft if needed and returns its id. */
  ensureTarget: () => Promise<string>;
  /** Sends a transcript (browser speech or typed) through the parser pipeline. */
  onTranscript: (text: string, source: "browser-speech" | "typed") => Promise<{ unresolved: boolean } | void>;
  disabled?: boolean;
  disabledReason?: string;
  lastHeard?: string | null;
  examples?: string[];
}

export function VoicePanel({ target, ensureTarget, onTranscript, disabled, disabledReason, lastHeard, examples = [] }: VoicePanelProps) {
  const cfg = useConfig();
  const [state, setState] = useState<VoiceState>("ready");
  const [level, setLevel] = useState(0);
  const [interim, setInterim] = useState("");
  const [heard, setHeard] = useState<string | null>(null);
  const [lang, setLang] = useState<"en-IN" | "hi-IN">(() =>
    typeof window !== "undefined" && localStorage.getItem("bolocart:voice-lang") === "hi-IN" ? "hi-IN" : "en-IN",
  );
  const [typed, setTyped] = useState("");
  const [typing, setTyping] = useState(false);
  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const callRef = useRef<{ stop: () => Promise<void> } | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finalRef = useRef("");
  const decayRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const provider = cfg.voice.provider;
  const speechSupported = provider === "bolna" || Boolean(getSpeechRecognition());

  // Real-activity level decay for browser speech (bumped by recognition events).
  useEffect(() => {
    decayRef.current = setInterval(() => setLevel((l) => (l > 0.02 ? l * 0.8 : 0)), 90);
    return () => {
      if (decayRef.current) clearInterval(decayRef.current);
    };
  }, []);

  const clearTimer = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  };

  const stopAll = useCallback(async () => {
    clearTimer();
    recRef.current?.stop();
    if (callRef.current) {
      await callRef.current.stop().catch(() => undefined);
      callRef.current = null;
      if (sessionIdRef.current) {
        void api(`/api/voice/session/${sessionIdRef.current}/end`, { body: {} }).catch(() => undefined);
        sessionIdRef.current = null;
      }
    }
  }, []);

  useEffect(() => () => void stopAll(), [stopAll]);

  async function submitText(text: string, source: "browser-speech" | "typed") {
    setState("processing");
    try {
      const res = await onTranscript(text, source);
      setState(res && res.unresolved ? "clarify" : "done");
    } catch {
      setState("error");
    }
  }

  async function startBrowser() {
    const SR = getSpeechRecognition();
    if (!SR) return;
    await ensureTarget();
    const rec = new SR();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    finalRef.current = "";
    setInterim("");
    rec.onstart = () => setState("listening");
    rec.onsoundstart = () => setLevel(0.4);
    rec.onspeechstart = () => setLevel(0.8);
    rec.onresult = (e) => {
      let interimText = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalRef.current += r[0].transcript + " ";
        else interimText += r[0].transcript;
      }
      setInterim((finalRef.current + interimText).trim());
      setLevel(1);
    };
    rec.onerror = (e) => {
      clearTimer();
      if (e.error === "not-allowed" || e.error === "service-not-allowed") setState("denied");
      else if (e.error === "no-speech") setState("ready");
      else if (e.error !== "aborted") setState("error");
    };
    rec.onend = () => {
      clearTimer();
      recRef.current = null;
      const text = finalRef.current.trim();
      if (text) {
        setHeard(text);
        setInterim("");
        void submitText(text, "browser-speech");
      } else setState((s) => (s === "listening" ? "ready" : s));
    };
    recRef.current = rec;
    setState("connecting");
    rec.start();
    timerRef.current = setTimeout(() => rec.stop(), cfg.voice.maxSessionSeconds * 1000);
  }

  async function startBolna() {
    setState("connecting");
    const targetId = await ensureTarget();
    const { BolnaWebCall } = await import("@bolna/web-call");
    const call = new BolnaWebCall({
      getSession: async () => {
        const res = await api<{ sessionId: string; session: unknown }>("/api/voice/session", {
          body: { target, targetId, language: lang === "hi-IN" ? "hi" : "en" },
        });
        sessionIdRef.current = res.sessionId;
        return res.session as never;
      },
    });
    call.on("state-change", (s: string) => {
      if (s === "connecting" || s === "ringing") setState("connecting");
      else if (s === "active") setState("listening");
      else if (s === "ended") setState((prev) => (prev === "error" || prev === "denied" ? prev : "done"));
    });
    let lastActivity = Date.now();
    const idle = setInterval(() => {
      // Inactivity timeout (cost control): hang up when nobody has spoken for a while.
      if (Date.now() - lastActivity > cfg.voice.idleTimeoutSeconds * 1000) void stopAll();
    }, 1000);
    call.on("volume-level", (v: number) => {
      if (v > 0.05) lastActivity = Date.now();
      setLevel(v);
      setState((prev) => (prev === "listening" || prev === "speaking" ? (v > 0.08 ? "speaking" : "listening") : prev));
    });
    call.on("error", (e: { code: string }) => {
      setState(e.code === "microphone_denied" ? "denied" : e.code === "connect_failed" ? "disconnected" : "error");
    });
    call.on("call-end", () => {
      clearTimer();
      clearInterval(idle);
      if (sessionIdRef.current) {
        void api(`/api/voice/session/${sessionIdRef.current}/end`, { body: {} }).catch(() => undefined);
        sessionIdRef.current = null;
      }
      callRef.current = null;
    });
    callRef.current = { stop: () => call.stop() };
    timerRef.current = setTimeout(() => void stopAll(), cfg.voice.maxSessionSeconds * 1000);
    await call.start();
  }

  async function toggle() {
    if (state === "listening" || state === "speaking" || state === "connecting") {
      await stopAll();
      if (provider === "bolna") setState("done");
      return;
    }
    try {
      if (provider === "bolna") await startBolna();
      else await startBrowser();
    } catch (err) {
      clearTimer();
      if (err instanceof ApiError && err.isNetwork) setState("disconnected");
      else setState("error");
    }
  }

  async function submitTyped(e: FormEvent) {
    e.preventDefault();
    const text = typed.trim();
    if (!text) return;
    setHeard(text);
    setTyped("");
    await submitText(text, "typed");
  }

  const active = state === "listening" || state === "speaking" || state === "connecting";
  const shownHeard = interim || lastHeard || heard;

  return (
    <section aria-label="Voice input" className="flex flex-col items-center gap-3">
      {provider === "browser" && speechSupported && (
        <div className="w-full max-w-[260px]">
          <Segmented
            label="Recognition language"
            value={lang}
            onChange={(v) => {
              setLang(v);
              localStorage.setItem("bolocart:voice-lang", v);
            }}
            options={[
              { value: "en-IN", label: "Hinglish" },
              { value: "hi-IN", label: "हिंदी" },
            ]}
          />
        </div>
      )}

      <div className="relative flex size-32 items-center justify-center">
        <span aria-hidden className="mic-ring absolute inset-0 rounded-full bg-ember-light/40" style={{ ["--level" as string]: active ? level : 0 }} />
        <button
          type="button"
          onClick={() => void toggle()}
          disabled={disabled || !speechSupported || state === "processing"}
          aria-pressed={active}
          aria-label={active ? "Stop listening" : "Start voice input"}
          className={cx(
            "relative flex size-24 flex-col items-center justify-center gap-1 rounded-full text-white transition active:scale-[0.96]",
            disabled || !speechSupported ? "bg-surface-sunken text-faint" : "grad-ember shadow-[var(--shadow-ember)]",
          )}
        >
          {state === "processing" ? (
            <Loader2 className="spin size-9" aria-hidden />
          ) : active ? (
            <Square className="size-8 fill-current" aria-hidden />
          ) : state === "denied" ? (
            <MicOff className="size-9" aria-hidden />
          ) : (
            <Mic className="size-10" aria-hidden />
          )}
          <span className="text-caption font-semibold">{active ? "Stop" : "Speak"}</span>
        </button>
      </div>

      <p aria-live="polite" className={cx("min-h-5 text-center text-body-sm font-medium", state === "error" || state === "denied" ? "text-coral-text" : "text-ink-soft")}>
        {disabled ? disabledReason : !speechSupported ? "Voice isn't supported in this browser. Type the order below or add items manually." : STATE_LABEL[state]}
      </p>
      <p className="text-center text-caption text-muted">
        {provider === "bolna" ? "Live AI voice (Bolna)" : "Demo voice: browser speech recognition + rule-based parser (no AI)"}
      </p>

      {shownHeard && (
        <div className="w-full rounded-md bg-surface-soft px-4 py-3" aria-live="polite">
          <p className="text-caption font-semibold uppercase tracking-[0.06em] text-muted">{interim ? "Hearing" : "Heard"}</p>
          <p className="text-body text-ink">“{shownHeard}”</p>
        </div>
      )}

      {typing ? (
        <form onSubmit={submitTyped} className="flex w-full flex-col gap-2">
          <label htmlFor={`typed-${target}`} className="text-body-sm font-medium text-ink-soft">
            Type or dictate a command (Wispr Flow works here)
          </label>
          <div className="flex gap-2">
            <input
              id={`typed-${target}`}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="e.g. aadha kilo chawal aur do Maggi"
              enterKeyHint="send"
              autoComplete="off"
              maxLength={600}
              className="h-12 min-w-0 flex-1 rounded-md border border-control bg-surface px-4 text-body focus:border-sky-500"
            />
            <Button type="submit" size="md" disabled={!typed.trim() || state === "processing"}>
              Apply
            </Button>
          </div>
          {examples.length > 0 && (
            <div className="flex flex-wrap gap-2" aria-label="Example commands">
              <span className="text-caption text-muted">Try:</span>
              {examples.map((ex) => (
                <button key={ex} type="button" onClick={() => setTyped(ex)} className="rounded-full bg-sky-50 px-3 py-1 text-caption font-medium text-sky-800 active:scale-[0.97]">
                  {ex}
                </button>
              ))}
            </div>
          )}
        </form>
      ) : (
        <Button variant="ghost" size="sm" icon={<Keyboard className="size-4" aria-hidden />} onClick={() => setTyping(true)}>
          Type a command instead
        </Button>
      )}
    </section>
  );
}
