"use client";
// Voice choices for this device. Only settings are stored, never speech or text.
import { useCallback, useState } from "react";
import { INPUT_CHOICES, type InputChoice, type ReplyChoice } from "@/lib/domain/languages";

export interface VoicePrefs {
  input: InputChoice;
  reply: ReplyChoice;
  muted: boolean;
}
const KEY = "bolocart:voice";
const DEFAULTS: VoicePrefs = { input: "auto", reply: "auto", muted: false };

function read(): VoicePrefs {
  if (typeof window === "undefined") return DEFAULTS;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<VoicePrefs>;
    const pick = (v: unknown) => ((INPUT_CHOICES as readonly unknown[]).includes(v) ? (v as InputChoice) : "auto");
    return { input: pick(raw.input), reply: pick(raw.reply), muted: raw.muted === true };
  } catch {
    return DEFAULTS;
  }
}

export function useVoicePrefs() {
  const [prefs, setPrefs] = useState(read);
  const update = useCallback((patch: Partial<VoicePrefs>) => {
    setPrefs((p) => {
      const next = { ...p, ...patch };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* private browsing: keep it for this visit */
      }
      return next;
    });
  }, []);
  return { prefs, update };
}
