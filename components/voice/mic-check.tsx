"use client";
// Optional check in the voice settings: does this phone's microphone pick up sound?
// It runs on the phone alone: nothing is uploaded or recorded, and the order is not touched.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Mic, Square } from "lucide-react";
import { Button, cx } from "@/components/ui";
import { micFailure, MicRecorder, recordingSupported } from "@/lib/client/recorder";
import { MicTally, type MicVerdict } from "@/lib/domain/mic-level";
import { LevelBars, type LevelSource } from "./level-bars";

const CHECK_SECONDS = 10;
/** People need a moment to start talking before silence means anything. */
const PATIENCE_SECONDS = 3;

/** site: refused for this site · ask: the question was closed · system: the phone refuses the whole browser. */
type Block = "site" | "ask" | "system";
type State =
  | { step: "idle" | "opening" | "allowed" | "interrupted" | "missing" | "failed" | "offline" }
  | { step: "listening"; verdict: MicVerdict; left: number; early: boolean }
  | { step: "done"; verdict: MicVerdict; early: boolean }
  | { step: "blocked"; by: Block };

async function micPermission(): Promise<PermissionStatus | null> {
  try {
    return await navigator.permissions.query({ name: "microphone" as PermissionName });
  } catch {
    return null; // not every browser can say
  }
}

export function MicCheck({ busy, onStart }: { busy: boolean; onStart: () => void }) {
  const [state, setState] = useState<State>({ step: "idle" });
  /** Goes up with every start and on leaving, so a late answer to an old permission question is dropped. */
  const run = useRef(0);
  const recorder = useRef<MicRecorder | null>(null);
  const meter = useRef<((level: number) => void) | null>(null);
  const onLevel = useCallback<LevelSource>((listener) => void (meter.current = listener), []);

  // Closing the sheet or leaving the screen turns the microphone off.
  useEffect(
    () => () => {
      run.current++;
      recorder.current?.cancel();
      recorder.current = null;
    },
    [],
  );

  // Allowed in the browser's settings while this is open? Say so without being asked.
  const blocked = state.step === "blocked";
  useEffect(() => {
    if (!blocked) return;
    let status: PermissionStatus | null = null;
    let open = true;
    const changed = () => status?.state === "granted" && setState({ step: "allowed" });
    void micPermission().then((s) => {
      if (!open || !s) return;
      status = s;
      s.addEventListener("change", changed);
    });
    return () => {
      open = false;
      status?.removeEventListener("change", changed);
    };
  }, [blocked]);

  async function start() {
    const attempt = ++run.current;
    const current = () => attempt === run.current;
    const heard = new MicTally();
    let seconds = 0;
    onStart(); // a reply still being spoken would pass the check for the user
    setState({ step: "opening" });
    try {
      const opened = await MicRecorder.start({
        maxSeconds: CHECK_SECONDS,
        keepAudio: false,
        onLevel: (level, at) => {
          if (!current()) return;
          seconds = at;
          meter.current?.(level);
          heard.add(level, at);
          const next = { step: "listening", verdict: heard.verdict, left: Math.max(0, Math.ceil(CHECK_SECONDS - at)), early: at < PATIENCE_SECONDS } as const;
          // About 20 levels a second arrive; the words change only now and then.
          setState((p) => (p.step === "listening" && p.verdict === next.verdict && p.left === next.left && p.early === next.early ? p : next));
        },
        onEnd: (_, stoppedBy) => {
          if (!current()) return;
          recorder.current = null;
          setState(stoppedBy === "interrupted" ? { step: "interrupted" } : { step: "done", verdict: heard.verdict, early: seconds < PATIENCE_SECONDS });
        },
      });
      if (!current()) return opened.cancel(); // closed while the browser was still asking
      recorder.current = opened;
      setState({ step: "listening", verdict: "silent", left: CHECK_SECONDS, early: true });
    } catch (err) {
      const why = micFailure(err);
      const allowed = why === "blocked" ? (await micPermission())?.state : undefined;
      if (!current()) return;
      setState(why === "blocked" ? { step: "blocked", by: allowed === "granted" ? "system" : allowed === "prompt" ? "ask" : "site" } : { step: why === "failed" && !navigator.onLine ? "offline" : why });
    }
  }

  const listening = state.step === "listening";
  const supported = recordingSupported();
  return (
    <section aria-labelledby="mic-check" className="flex flex-col gap-3 rounded-md bg-surface-soft p-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="min-w-36 flex-1">
          <h3 id="mic-check" className="text-label font-semibold">Microphone</h3>
          <p className="text-caption text-muted">Optional. Checks for sound only. Nothing is sent or saved.</p>
        </div>
        {supported && (
          // One button throughout, so keyboard and screen-reader focus never gets lost.
          <Button
            size="sm"
            variant={listening ? "night" : "outline"}
            className="whitespace-nowrap"
            aria-disabled={state.step === "opening" || undefined}
            disabled={busy}
            icon={listening ? <Square className="size-3.5 fill-current" aria-hidden /> : <Mic className="size-4" aria-hidden />}
            onClick={() => (listening ? recorder.current?.stop() : state.step !== "opening" && void start())}
          >
            {listening ? "Stop" : state.step === "idle" || state.step === "opening" || state.step === "allowed" ? "Test mic" : "Test again"}
          </Button>
        )}
      </div>
      {listening && (
        <div>
          <LevelBars onLevel={onLevel} />
          <p className="tnum text-center text-caption text-muted">Stops by itself in {state.left} s</p>
        </div>
      )}
      <div role="status">
        {!supported ? (
          <Note tone="warn">{window.isSecureContext ? "This browser can't use the microphone here." : "The microphone works only on a secure page (https)."} You can still type or pick items.</Note>
        ) : busy ? (
          <Note>Finish or cancel the current recording first.</Note>
        ) : (
          describe(state)
        )}
      </div>
    </section>
  );
}

function describe(state: State): ReactNode {
  switch (state.step) {
    case "idle":
      return null;
    case "opening":
      return <Note>Opening the microphone. If your browser asks, choose Allow.</Note>;
    case "allowed":
      return <Note tone="good">The microphone is allowed now. Tap Test mic.</Note>;
    case "interrupted":
      return <Note tone="warn">The check stopped because the microphone was interrupted. Tap Test again.</Note>;
    case "missing":
      return <Note tone="warn">No microphone was found. Connect one and tap Test again, or type the order.</Note>;
    case "failed":
      return <Note tone="warn">The microphone couldn&apos;t start. Close other apps using it and tap Test again.</Note>;
    case "offline":
      return <Note tone="warn">You&apos;re offline, so the check couldn&apos;t load. Voice needs a connection too. Typed and picked items are saved on this phone.</Note>;
    case "listening":
      if (state.verdict === "silent" && state.early) return <Note>Say something, like “do packet Maggi”.</Note>;
      return <Heard verdict={state.verdict} />;
    case "done":
      if (state.verdict === "silent" && state.early) return <Note>That was too short to tell. Tap Test again and say a few words.</Note>;
      return <Heard verdict={state.verdict} />;
    case "blocked":
      return <Blocked by={state.by} />;
  }
}

function Heard({ verdict }: { verdict: MicVerdict }) {
  if (verdict === "clear") return <Note tone="good">Sound is coming through clearly.</Note>;
  if (verdict === "faint") return <Note tone="warn">I can hear something, but it&apos;s faint. Hold the phone closer or speak up a little.</Note>;
  return <Note tone="warn">I can&apos;t hear anything. Check that nothing covers the mic, that it isn&apos;t muted, and that a Bluetooth headset isn&apos;t connected by mistake.</Note>;
}

function Blocked({ by }: { by: Block }) {
  if (by === "ask") return <Note tone="warn">The microphone wasn&apos;t allowed. Tap Test again and choose Allow when your browser asks.</Note>;
  if (by === "system")
    return <Note tone="warn">This site is allowed, but your phone is blocking the browser. In the phone&apos;s settings, open this browser&apos;s permissions and turn on Microphone. Until then you can type the order.</Note>;
  return (
    <Note tone="warn">
      The microphone is blocked for this site. To turn it on:
      <ol className="mt-1 list-decimal pl-5 font-normal">
        <li>Tap the icon beside the web address and open the site&apos;s settings.</li>
        <li>Set Microphone to Allow.</li>
        <li>Come back and tap Test again. If it stays blocked, reload the page. Your order is kept.</li>
      </ol>
      <p className="mt-1 font-normal">Until then you can type the order.</p>
    </Note>
  );
}

/** Icon, colour and words together, so the result never depends on colour alone. */
function Note({ tone = "plain", children }: { tone?: "plain" | "good" | "warn"; children: ReactNode }) {
  const Icon = tone === "good" ? CheckCircle2 : tone === "warn" ? AlertTriangle : null;
  return (
    <div className={cx("flex items-start gap-2 text-body-sm font-medium", tone === "plain" ? "text-ink-soft" : cx("rounded-md p-3", tone === "good" ? "bg-meadow-soft text-meadow-text" : "bg-sun-soft text-sun-text"))}>
      {Icon && <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
