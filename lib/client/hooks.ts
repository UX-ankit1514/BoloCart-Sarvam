"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { doc, onSnapshot, type Query } from "firebase/firestore";
import { clientDb } from "./firebase";
import { plain } from "./format";

type LiveDoc<T> = { key: string | null; data: T | null; error: string | null };
type LiveList<T> = { key: string | null; data: T[]; error: string | null };

const friendly = (code: string) => (code === "permission-denied" ? "You don't have access to this." : "Connection problem. Retrying…");

/** Live Firestore document (read via security rules). */
export function useDocLive<T>(path: string | null): { data: T | null; loading: boolean; error: string | null } {
  const [state, setState] = useState<LiveDoc<T>>({ key: null, data: null, error: null });
  useEffect(() => {
    if (!path) return;
    return onSnapshot(
      doc(clientDb(), path),
      (snap) => setState({ key: path, data: snap.exists() ? plain<T>(snap.data()) : null, error: null }),
      (err) => setState({ key: path, data: null, error: friendly(err.code) }),
    );
  }, [path]);
  const current = path !== null && state.key === path;
  return { data: current ? state.data : null, loading: path !== null && !current, error: current ? state.error : null };
}

/** Live Firestore query. `key` identifies the query; the listener is rebuilt only when it changes. */
export function useQueryLive<T>(key: string | null, build: () => Query): { data: T[]; loading: boolean; error: string | null } {
  const [state, setState] = useState<LiveList<T>>({ key: null, data: [], error: null });
  useEffect(() => {
    if (!key) return;
    return onSnapshot(
      build(),
      (snap) => setState({ key, data: snap.docs.map((d) => plain<T>(d.data())), error: null }),
      (err) => setState({ key, data: [], error: friendly(err.code) }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const current = key !== null && state.key === key;
  return { data: current ? state.data : [], loading: key !== null && !current, error: current ? state.error : null };
}

/** Wall-clock time that updates every `intervalMs` (keeps render pure). */
export function useNow(intervalMs = 30_000): number {
  return useSyncExternalStore(
    (notify) => {
      const id = setInterval(notify, intervalMs);
      return () => clearInterval(id);
    },
    () => Math.floor(Date.now() / intervalMs) * intervalMs,
    () => 0,
  );
}

/** True only after hydration on the client. */
export function useIsClient(): boolean {
  return useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
}
