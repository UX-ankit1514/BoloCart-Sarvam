"use client";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Check, ChevronDown, Keyboard, Languages, Loader2, Mic, Plus, RotateCw, Square, Volume2, VolumeX } from "lucide-react";
import { useConfig, useOnline } from "@/components/providers";
import { Button, cx, IconButton, Sheet } from "@/components/ui";
import { INPUT_CHOICES, LANGUAGE_INFO, type InputChoice } from "@/lib/domain/languages";
import { formatPaise } from "@/lib/domain/money";
import { describeChange, type Feedback } from "./feedback";
import type { Voice, VoiceProblem } from "./use-voice";

/** Most common ways of speaking first. */
const CHOICES: readonly InputChoice[] = ["auto", "hinglish", "hi", "en", ...INPUT_CHOICES.filter((c) => !["auto", "hinglish", "hi", "en"].includes(c))];
const choiceLabel = (c: InputChoice) => (c === "auto" ? "Auto" : LANGUAGE_INFO[c].native.split(" (")[0]);
const speechLang = (c: InputChoice) => (c === "auto" ? undefined : LANGUAGE_INFO[c].code);
const clock = (s: number) => `0:${String(s).padStart(2, "0")}`;

/** Bars follow the real microphone level and stay flat without it. */
function LevelBars({ voice, className }: { voice: Voice; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const { onLevel } = voice;
  useEffect(() => {
    const bars = Array.from(box.current?.children ?? []) as HTMLElement[];
    const recent = bars.map(() => 0);
    onLevel((level) => {
      recent.push(level);
      recent.shift();
      bars.forEach((b, i) => (b.style.transform = `scaleY(${Math.max(0.08, recent[i])})`));
    });
    return () => onLevel(null);
  }, [onLevel]);
  return (
    <div ref={box} aria-hidden className={cx("flex h-10 items-center justify-center gap-[3px]", className)}>
      {Array.from({ length: 28 }, (_, i) => (
        <span key={i} className="level-bar h-full w-1 shrink-0 rounded-full bg-ember" />
      ))}
    </div>
  );
}

function providerNote(cfg: ReturnType<typeof useConfig>["voice"]) {
  if (cfg.provider === "browser") return "Demo voice: browser speech recognition + rule-based parser (no AI)";
  return cfg.fixture ? "Test fixture: scripted replies, not live Sarvam" : "Voice by Sarvam";
}

export function LanguageSheet({ voice, open, onClose }: { voice: Voice; open: boolean; onClose: () => void }) {
  const { prefs, setPrefs } = voice;
  const demo = useConfig().voice.provider === "browser";
  const inputs: readonly InputChoice[] = demo ? ["hinglish", "hi"] : CHOICES;
  const input = demo && prefs.input !== "hi" ? "hinglish" : prefs.input;
  const list = (name: string, value: InputChoice, options: readonly InputChoice[], auto: string, onPick: (c: InputChoice) => void) => (
    <div role="radiogroup" aria-label={name} className="grid grid-cols-2 gap-2">
      {options.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value === c}
          onClick={() => onPick(c)}
          className={cx(
            "flex min-h-12 items-center justify-between gap-2 rounded-md border px-3 py-2 text-left active:scale-[0.98]",
            c === "auto" && "col-span-2",
            value === c ? "border-sky-500 bg-sky-50 text-action" : "border-control bg-surface text-ink",
          )}
        >
          <span className="min-w-0">
            <span className="block text-body font-semibold leading-snug" lang={speechLang(c)}>{c === "auto" ? "Auto" : choiceLabel(c)}</span>
            <span className="block text-caption text-muted">{c === "auto" ? auto : c === "hinglish" ? "Hindi + English mixed" : c === "en" ? "Indian English" : LANGUAGE_INFO[c].english}</span>
          </span>
          {value === c && <Check className="size-4 shrink-0" aria-hidden />}
        </button>
      ))}
    </div>
  );
  return (
    <Sheet open={open} onClose={onClose} title="Voice language">
      <div className="flex flex-col gap-5">
        <section className="flex flex-col gap-2">
          <h3 className="text-label font-semibold">I speak</h3>
          {list("I speak", input, inputs, "Works it out each time. You can switch mid-order.", (c) => setPrefs({ input: c }))}
        </section>
        {!demo && (
          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-label font-semibold">BoloCart answers in</h3>
              <Button size="sm" variant={prefs.muted ? "outline" : "soft"} aria-pressed={!prefs.muted} icon={prefs.muted ? <VolumeX className="size-4" aria-hidden /> : <Volume2 className="size-4" aria-hidden />} onClick={() => setPrefs({ muted: !prefs.muted })}>
                {prefs.muted ? "Sound off" : "Sound on"}
              </Button>
            </div>
            {list("BoloCart answers in", prefs.reply, CHOICES, "Same language you speak", (c) => setPrefs({ reply: c }))}
          </section>
        )}
        <p className="text-caption text-muted">Product names stay as they are in your catalog. Saved on this phone only.</p>
      </div>
    </Sheet>
  );
}

export function LanguageChip({ voice }: { voice: Voice }) {
  const [open, setOpen] = useState(false);
  const demo = useConfig().voice.provider === "browser";
  const input = demo && voice.prefs.input !== "hi" ? "hinglish" : voice.prefs.input;
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-surface-soft px-4 text-body-sm font-semibold text-ink-soft active:scale-[0.97]">
        <Languages className="size-4" aria-hidden />
        <span>
          <span className="sr-only">Voice language: </span>
          {input === "auto" ? "Auto language" : choiceLabel(input)}
        </span>
        <ChevronDown className="size-4" aria-hidden />
      </button>
      <LanguageSheet voice={voice} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

const STATUS: Record<Voice["phase"], string> = { idle: "", starting: "Opening the microphone…", recording: "Listening. Tap Stop when you're done.", working: "Working out what you said…" };

/** The one place that failed voice explains itself, with a way forward beside it. */
export function VoiceProblemNote({ voice, onType }: { voice: Voice; onType: (text?: string) => void }) {
  const p: VoiceProblem | null = voice.problem;
  if (!p) return null;
  return (
    <div role="alert" className="flex w-full flex-col gap-2 rounded-md bg-sun-soft p-3 text-left text-body-sm text-sun-text">
      <p className="font-medium">{p.message}</p>
      {p.heard && <p className="text-ink" dir="auto">Heard: “{p.heard}”</p>}
      <div className="flex flex-wrap gap-2">
        {p.canResend && (
          <Button size="sm" variant="outline" icon={<RotateCw className="size-4" aria-hidden />} onClick={voice.resend}>
            Send again
          </Button>
        )}
        <Button size="sm" variant="outline" icon={<Keyboard className="size-4" aria-hidden />} onClick={() => onType(p.heard)}>
          {p.heard ? "Fix as text" : "Type instead"}
        </Button>
      </div>
    </div>
  );
}

/** Empty list: one obvious action, with an example in the chosen language. */
export function VoiceHero({ voice, noun, example, onType, onPick }: { voice: Voice; noun: "order" | "delivery"; example: string; onType: (text?: string) => void; onPick: () => void }) {
  const cfg = useConfig().voice;
  const online = useOnline();
  const recording = voice.phase === "recording";
  const waiting = voice.phase === "starting" || voice.phase === "working";
  const usable = online && voice.supported;
  return (
    <section aria-label="Voice input" className="flex max-h-[640px] flex-1 flex-col items-center justify-between gap-4 rounded-card border border-hairline bg-surface px-5 pb-4 pt-4 text-center shadow-sm">
      <LanguageChip voice={voice} />
      <div className="flex min-h-20 flex-col items-center justify-center gap-1">
        {recording ? (
          <>
            {cfg.provider === "sarvam" ? <LevelBars voice={voice} /> : <p className="text-body text-ink" dir="auto">{voice.interim || "…"}</p>}
            <p className="tnum text-body-sm font-semibold text-ember-text">{clock(voice.secondsLeft)} left</p>
          </>
        ) : (
          <>
            <p className="text-body-sm text-muted">Say the whole {noun}, like</p>
            <p className="max-w-[24ch] text-title-3 font-semibold leading-normal" lang={speechLang(voice.prefs.input === "auto" ? "hinglish" : voice.prefs.input)}>“{example}”</p>
          </>
        )}
      </div>
      <button
        type="button"
        onClick={recording ? voice.stop : waiting ? undefined : voice.start}
        disabled={!usable && !recording && !waiting} // a lost connection must never take Stop away
        aria-disabled={waiting || undefined} // stays focusable, so Stop is right under the same key
        className={cx(
          "flex size-36 flex-col items-center justify-center gap-1.5 rounded-full text-title-3 font-semibold transition-transform duration-150 ease-[var(--ease-standard)] active:scale-[0.97]",
          !usable && !recording ? "bg-surface-sunken text-faint" : recording ? "bg-night text-white shadow-lg" : "grad-ember text-white shadow-[var(--shadow-ember)]",
        )}
      >
        {waiting ? <Loader2 className="spin size-9" aria-hidden /> : recording ? <Square className="size-8 fill-current" aria-hidden /> : <Mic className="size-11" aria-hidden />}
        {recording ? "Stop" : waiting ? <span className="text-body-sm">Wait</span> : "Speak"}
      </button>
      <p role="status" className="min-h-5 text-body-sm font-medium text-ink-soft">
        {!online && voice.phase === "idle" ? "Voice needs a connection. Typed and picked items are saved on this phone." : !voice.supported ? "Voice isn't available in this browser. Type or pick items below." : STATUS[voice.phase] || "Tap once to start, once more to stop."}
      </p>
      <VoiceProblemNote voice={voice} onType={onType} />
      {recording || waiting ? (
        <Button variant="ghost" size="sm" onClick={voice.cancel}>Cancel</Button>
      ) : (
        <div className="grid w-full grid-cols-2 gap-2">
          <Button variant="outline" size="md" icon={<Keyboard className="size-4" aria-hidden />} onClick={() => onType()}>Type</Button>
          <Button variant="outline" size="md" icon={<Plus className="size-4" aria-hidden />} onClick={onPick}>Pick items</Button>
        </div>
      )}
      <p className="text-caption text-muted">{providerNote(cfg)}</p>
    </section>
  );
}

/** With items on screen: voice, total and the next action stay in reach and the list stays visible. */
export function VoiceDock({ voice, children, above, onType }: { voice: Voice; children: ReactNode; above?: ReactNode; onType: (text?: string) => void }) {
  const cfg = useConfig().voice;
  const online = useOnline();
  const stopRef = useRef<HTMLButtonElement>(null);
  const speakRef = useRef<HTMLButtonElement>(null);
  const hadFocus = useRef(false);
  const idle = voice.phase === "idle";
  // The first result swaps the big button for this bar: keep the keyboard on Speak.
  const greeted = useRef(false);
  const hasResult = Boolean(above);
  useEffect(() => {
    if (!hasResult || greeted.current) return;
    greeted.current = true;
    if (document.activeElement === document.body) speakRef.current?.focus({ preventScroll: true });
  }, [hasResult]);
  // Speak and Stop replace each other, so carry keyboard and screen-reader focus across.
  useEffect(() => {
    if (voice.phase === "recording" && hadFocus.current) stopRef.current?.focus({ preventScroll: true });
    if (idle && hadFocus.current) {
      hadFocus.current = false;
      speakRef.current?.focus({ preventScroll: true });
    }
  }, [voice.phase, idle]);
  return (
    <DockPanel>
      <p role="status" className="sr-only">{STATUS[voice.phase]}</p>
      {idle ? (
        <div className="flex flex-col gap-3">
          <VoiceProblemNote voice={voice} onType={onType} />
          {!voice.problem && above}
          <div className="flex flex-wrap items-center gap-2">
            <button
              ref={speakRef}
              type="button"
              onClick={() => {
                hadFocus.current = true;
                voice.start();
              }}
              disabled={!online || !voice.supported}
              className="flex min-h-14 min-w-14 shrink-0 flex-col items-center justify-center gap-0.5 rounded-[20px] bg-ember-soft text-caption font-semibold text-ember-text transition-transform duration-150 active:scale-[0.97] disabled:bg-surface-sunken disabled:text-muted"
            >
              <Mic className="size-6" aria-hidden />
              Speak
            </button>
            {children}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <div className="min-w-32 flex-1">
            {voice.phase === "recording" ? (
              <>
                {cfg.provider === "sarvam" ? <LevelBars voice={voice} className="justify-start overflow-hidden" /> : <p className="line-clamp-2 min-h-10 text-body-sm" dir="auto">{voice.interim || "Listening…"}</p>}
                <p className="tnum text-caption font-semibold text-ember-text">Listening · {clock(voice.secondsLeft)} left</p>
              </>
            ) : (
              <p className="flex min-h-14 items-center gap-2 text-body-sm font-medium text-ink-soft">
                <Loader2 className="spin size-5 shrink-0" aria-hidden />
                {STATUS[voice.phase]}
              </p>
            )}
          </div>
          <Button variant="ghost" size="md" className="px-3" onClick={voice.cancel}>Cancel</Button>
          {voice.phase === "recording" && (
            <button ref={stopRef} type="button" onClick={voice.stop} className="flex min-h-14 min-w-24 items-center justify-center gap-2 rounded-full bg-night px-5 text-label font-semibold text-white transition-transform duration-150 active:scale-[0.97]">
              <Square className="size-4 fill-current" aria-hidden />
              Stop
            </button>
          )}
        </div>
      )}
    </DockPanel>
  );
}

/** Floating card above the tab bar. The list fades out behind it instead of colliding with it. */
export function DockPanel({ children }: { children: ReactNode }) {
  return (
    <div className="dock-panel sticky z-20">
      <div className="relative rounded-card border border-hairline bg-surface p-3 shadow-lg">{children}</div>
    </div>
  );
}

/** What just changed, the new total, and a way back. */
export function ChangeStrip({ feedback, voice, showTotal = true, onUndo, busy }: { feedback: Feedback; voice?: Voice; showTotal?: boolean; onUndo?: () => void; busy?: boolean }) {
  const { result, reply, heard, note } = feedback;
  const summary = result.undone ? "Last change undone" : result.changes.length > 2 ? `${result.changes.length} items updated` : result.changes.map(describeChange).join(" · ");
  const totalMoved = showTotal && result.previous_total_paise !== result.current_total_paise;
  return (
    <div className="border-b border-hairline pb-1">
      <div role="status">
        {heard && <p className="truncate text-caption text-muted" dir="auto">“{heard}”</p>}
        <p className="text-body-sm font-semibold leading-snug text-ink [overflow-wrap:anywhere]" lang={reply?.lang} dir="auto">{reply?.text ?? (summary || result.errors[0]?.message || "Nothing changed")}</p>
        {note && <p className="text-caption text-sun-text">{note}</p>}
      </div>
      <div className="flex min-h-11 flex-wrap items-center gap-1">
        <p className="tnum min-w-0 flex-1 text-body-sm text-muted">
          {totalMoved && (
            <>
              <span className="sr-only">Total was </span>
              {formatPaise(result.previous_total_paise)} <span aria-hidden>→</span>
              <span className="sr-only">, now </span> <b className="text-ink">{formatPaise(result.current_total_paise)}</b>
            </>
          )}
        </p>
      {voice?.canReplay && (
        <IconButton label={voice.speaking ? "Stop the spoken reply" : "Play the reply again"} plain onClick={voice.speaking ? voice.hush : voice.replay}>
          {voice.speaking ? <Square className="size-4 fill-current" /> : <Volume2 className="size-5" />}
        </IconButton>
      )}
      {onUndo && (
        <Button variant="ghost" size="sm" className="px-3" disabled={busy} onClick={onUndo}>Undo</Button>
      )}
      </div>
    </div>
  );
}

/** Typing is a first-class way in: same parser online and offline, never sent to an AI. */
export function TypeSheet({ open, initial, examples, onClose, onSubmit }: { open: boolean; initial: string; examples: string[]; onClose: () => void; onSubmit: (text: string) => Promise<void> }) {
  return (
    <Sheet open={open} onClose={onClose} title="Type items">
      {open && <TypeForm initial={initial} examples={examples} onDone={onClose} onSubmit={onSubmit} />}
    </Sheet>
  );
}
function TypeForm({ initial, examples, onDone, onSubmit }: { initial: string; examples: string[]; onDone: () => void; onSubmit: (text: string) => Promise<void> }) {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await onSubmit(text.trim());
      onDone();
    } catch {
      setBusy(false); // the message is shown by the caller; keep the text
    }
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label htmlFor="typed-items" className="text-body-sm font-medium text-ink-soft">Items, a change, or an answer (English, Hindi or Hinglish)</label>
      <textarea id="typed-items" rows={2} value={text} onChange={(e) => setText(e.target.value)} maxLength={600} autoComplete="off" enterKeyHint="send" autoFocus placeholder="e.g. aadha kilo chawal aur do Maggi"
        onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && void submit(e)}
        className="min-h-20 rounded-md border border-control bg-surface px-4 py-3 text-body focus:border-sky-500" />
      <Button type="submit" block loading={busy} disabled={!text.trim()}>Apply</Button>
      <div className="flex flex-wrap gap-2" aria-label="Examples">
        {examples.map((ex) => (
          <button key={ex} type="button" onClick={() => setText(ex)} className="min-h-11 rounded-full bg-sky-50 px-4 text-body-sm font-medium text-sky-800 active:scale-[0.97]">{ex}</button>
        ))}
      </div>
    </form>
  );
}
