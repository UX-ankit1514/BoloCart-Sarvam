"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { onAuthStateChanged, signOut as fbSignOut, type User } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import type { PublicConfig } from "@/lib/server/config";
import type { Role } from "@/lib/domain/types";
import { clientAuth, clientDb, initFirebase } from "@/lib/client/firebase";
import { api, ApiError } from "@/lib/client/api";
import { localStore } from "@/lib/client/local-store";
import { useIsClient } from "@/lib/client/hooks";

// ── Config ──────────────────────────────────────────────────────────────────
const ConfigContext = createContext<PublicConfig | null>(null);
export function useConfig(): PublicConfig {
  const cfg = useContext(ConfigContext);
  if (!cfg) throw new Error("ConfigContext missing");
  return cfg;
}

// ── Session ─────────────────────────────────────────────────────────────────
export interface StoreInfo {
  storeId: string;
  name: string;
  preferredLanguage?: string;
  taxEnabled?: boolean;
  address?: string | null;
  contactNumber?: string | null;
  gstin?: string | null;
  isDemo?: boolean;
}
export interface MeResponse {
  user: { uid: string; email: string | null; displayName: string | null };
  membership: { storeId: string; role: Role; status: string; displayName: string } | null;
  store: StoreInfo | null;
}
export type SessionStatus = "loading" | "signed-out" | "needs-store" | "ready" | "revoked" | "error";
export interface Session {
  status: SessionStatus;
  user: User | null;
  me: MeResponse | null;
  role: Role | null;
  storeId: string | null;
  displayName: string;
  /** Prefix for IndexedDB keys: isolates local data per user and store. */
  localPrefix: string;
  error: string | null;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}
const SessionContext = createContext<Session | null>(null);
export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error("SessionContext missing");
  return s;
}

const ME_CACHE = "bolocart:me:";

function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [status, setStatus] = useState<SessionStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  const load = useCallback(async (u: User | null) => {
    if (!u) {
      setMe(null);
      setStatus("signed-out");
      return;
    }
    try {
      const data = await api<MeResponse>("/api/me");
      setMe(data);
      localStorage.setItem(ME_CACHE + u.uid, JSON.stringify(data));
      if (!data.membership) setStatus("needs-store");
      else if (data.membership.status !== "ACTIVE") setStatus("revoked");
      else setStatus("ready");
      setError(null);
    } catch (err) {
      // Offline: fall back to the last known identity so drafts stay usable.
      const cached = localStorage.getItem(ME_CACHE + u.uid);
      if (err instanceof ApiError && err.isNetwork && cached) {
        const data = JSON.parse(cached) as MeResponse;
        setMe(data);
        setStatus(data.membership?.status === "ACTIVE" ? "ready" : "needs-store");
      } else if (err instanceof ApiError && err.code === "UNAUTHENTICATED") {
        await fbSignOut(clientAuth());
      } else {
        setError(err instanceof Error ? err.message : "Could not load your account");
        setStatus("error");
      }
    }
  }, []);

  useEffect(() => {
    return onAuthStateChanged(clientAuth(), (u) => {
      setUser(u);
      setStatus("loading");
      void load(u);
    });
  }, [load]);

  // Revocation: watch my own membership doc; on removal clear local data and stop.
  const storeId = me?.membership?.storeId ?? null;
  useEffect(() => {
    if (!user || !storeId || status !== "ready") return;
    const unsub = onSnapshot(
      doc(clientDb(), `stores/${storeId}/members/${user.uid}`),
      (snap) => {
        if (snap.exists() && snap.get("status") !== "ACTIVE") {
          void localStore.clearPrefix(`${user.uid}:${storeId}:`);
          localStorage.removeItem(ME_CACHE + user.uid);
          setStatus("revoked");
          toast.show("Your access to this store was removed by the owner.", "error");
        }
      },
      () => undefined,
    );
    return unsub;
  }, [user, storeId, status, toast]);

  const value = useMemo<Session>(
    () => ({
      status,
      user,
      me,
      role: me?.membership?.role ?? null,
      storeId,
      displayName: me?.membership?.displayName ?? me?.user.displayName ?? "",
      localPrefix: user && storeId ? `${user.uid}:${storeId}:` : "anon:",
      error,
      refresh: () => load(clientAuth().currentUser),
      signOut: async () => {
        if (user) localStorage.removeItem(ME_CACHE + user.uid);
        await fbSignOut(clientAuth());
      },
    }),
    [status, user, me, storeId, error, load],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

// ── Toasts (announced through an aria-live region) ──────────────────────────
type ToastTone = "info" | "success" | "error";
interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}
interface ToastApi {
  show: (message: string, tone?: ToastTone) => void;
}
const ToastContext = createContext<ToastApi | null>(null);
export function useToast(): ToastApi {
  const t = useContext(ToastContext);
  if (!t) throw new Error("ToastContext missing");
  return t;
}

function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const show = useCallback((message: string, tone: ToastTone = "info") => {
    const id = ++seq.current;
    setItems((list) => [...list.slice(-2), { id, message, tone }]);
    setTimeout(() => setItems((list) => list.filter((i) => i.id !== id)), tone === "error" ? 6000 : 3500);
  }, []);
  const api = useMemo(() => ({ show }), [show]);
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div aria-live="polite" role="status" className="pointer-events-none fixed inset-x-0 top-0 z-[60] flex flex-col items-center gap-2 px-4 pt-[calc(12px+env(safe-area-inset-top,0px))]">
        {items.map((t) => (
          <div
            key={t.id}
            className={`toast-in pointer-events-auto max-w-md rounded-md px-4 py-3 text-body-sm font-medium shadow-lg ${
              t.tone === "error" ? "bg-coral-soft text-coral-text" : t.tone === "success" ? "bg-meadow-soft text-meadow-text" : "bg-surface text-ink"
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// ── Online status ───────────────────────────────────────────────────────────
export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

export function Providers({ config, children }: { config: PublicConfig; children: ReactNode }) {
  // Firebase needs `window` (emulator host), so it initializes on the client only.
  const ready = useIsClient();
  if (ready) initFirebase(config);
  return (
    <ConfigContext.Provider value={config}>
      <ToastProvider>{ready ? <SessionProvider>{children}</SessionProvider> : <Splash />}</ToastProvider>
    </ConfigContext.Provider>
  );
}

export function Splash({ label = "Loading BoloCart…" }: { label?: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-canvas" role="status" aria-live="polite">
      <div className="grad-ember flex size-14 items-center justify-center rounded-full text-title-3 font-bold text-white shadow-[var(--shadow-ember)]">B</div>
      <p className="text-body-sm text-muted">{label}</p>
    </div>
  );
}
