"use client";
// Draft composer shared by the helper (Send to owner) and the solo owner (Review & bill).
// Server is the source of truth (live Firestore listener). Offline, edits apply locally
// with the same domain engine and queue with stable action ids; sends keep their
// original submission id and retry on reconnect, so the owner receives exactly one order.
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { doc, getDocFromServer } from "firebase/firestore";
import { CheckCircle2, CircleSlash, Plus, RotateCcw, Send, ShoppingBasket } from "lucide-react";
import { applyOrderActions, type ActionBatchResult, type OrderAction } from "@/lib/domain/order-actions";
import { parseTranscript } from "@/lib/domain/voice-parser";
import { estimateDraftTotal } from "@/lib/domain/pricing";
import type { HistoryEntry, OrderLine } from "@/lib/domain/types";
import { api, ApiError, errorMessage } from "@/lib/client/api";
import { useCatalog } from "@/lib/client/catalog";
import { clientDb } from "@/lib/client/firebase";
import { orderNo } from "@/lib/client/format";
import { useDocLive } from "@/lib/client/hooks";
import { newId } from "@/lib/client/ids";
import { localStore } from "@/lib/client/local-store";
import type { OrderView } from "@/lib/client/types";
import { Splash, useOnline, useSession, useToast } from "@/components/providers";
import { Banner, Button, Card, EmptyState, LinkButton, Money, Sheet, StatusTag } from "@/components/ui";
import { VoicePanel } from "@/components/voice/voice-panel";
import { LineCard } from "./line-card";
import { ProductPicker } from "./product-picker";

interface LocalDraft {
  orderId: string;
  created: boolean;
  items: OrderLine[];
  history: HistoryEntry[];
  queue: { actionId: string; actions: OrderAction[] }[];
  pendingSubmit: { submissionId: string } | null;
}

const EXAMPLES = ["aadha kilo chawal aur ek Diet Coke", "do packet 70 gram wali Maggi", "Aadha kilo dal, sau rupaye kilo", "chawal hata do", "total kitna hua"];

function Composer({ mode }: { mode: "helper" | "owner" }) {
  const session = useSession();
  const toast = useToast();
  const online = useOnline();
  const router = useRouter();
  const params = useSearchParams();
  const prefix = session.localPrefix;
  const pointerKey = `${prefix}currentDraft:${mode}`;
  const { products: catalog, cached } = useCatalog(prefix);

  const [loaded, setLoaded] = useState(false);
  const [local, setLocal] = useState<LocalDraft | null>(null);
  const localRef = useRef<LocalDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [sendState, setSendState] = useState<"idle" | "sending" | "waiting" | "sent">("idle");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [lastResult, setLastResult] = useState<ActionBatchResult | null>(null);
  const flushing = useRef(false);

  const orderId = local?.orderId ?? null;
  const live = useDocLive<OrderView>(orderId && local?.created ? `stores/${session.storeId}/orders/${orderId}` : null);
  const server = live.data;
  const serverRef = useRef<OrderView | null>(null);
  useEffect(() => {
    serverRef.current = server;
  }, [server]);

  const save = useCallback(
    async (next: LocalDraft | null) => {
      localRef.current = next;
      setLocal(next);
      if (next) {
        await localStore.set(`${prefix}draft:${next.orderId}`, next);
        await localStore.set(pointerKey, next.orderId);
      }
    },
    [prefix, pointerKey],
  );

  // Restore the current draft (URL first, then this device's pointer).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const fromUrl = params.get("order");
      const id = fromUrl ?? (await localStore.get<string>(pointerKey)) ?? null;
      if (id && !cancelled) {
        const saved = await localStore.get<LocalDraft>(`${prefix}draft:${id}`);
        const draft = saved ?? { orderId: id, created: true, items: [], history: [], queue: [], pendingSubmit: null };
        localRef.current = draft;
        setLocal(draft);
        if (draft.pendingSubmit) setSendState("waiting");
      }
      if (!cancelled) setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const report = useCallback(
    (result: ActionBatchResult | null, offline = false) => {
      if (!result) return;
      setLastResult(result);
      const msg = result.errors[0]?.message ?? result.messages[result.messages.length - 1];
      if (result.errors.length && !result.applied_items) toast.show(msg ?? "Nothing changed", "error");
      else if (offline) toast.show("Saved on this device · will sync when online", "info");
    },
    [toast],
  );

  const ensureOrder = useCallback(async (): Promise<string> => {
    let d = localRef.current;
    if (!d) {
      d = { orderId: newId(), created: false, items: [], history: [], queue: [], pendingSubmit: null };
      await save(d);
    }
    if (!d.created) {
      try {
        await api("/api/orders", { body: { orderId: d.orderId } });
        d = { ...localRef.current!, created: true };
        await save(d);
      } catch (e) {
        if (!(e instanceof ApiError && e.isNetwork)) throw e;
      }
    }
    return d.orderId;
  }, [save]);

  const doSubmit = useCallback(
    async (submissionId: string, hadQueue: boolean) => {
      const d = localRef.current;
      if (!d) return;
      setSendState("sending");
      try {
        let revision = serverRef.current?.revision;
        if (hadQueue || revision === undefined) {
          const snap = await getDocFromServer(doc(clientDb(), `stores/${session.storeId}/orders/${d.orderId}`));
          revision = snap.get("revision") as number;
        }
        const res = await api<{ orderNumber: number }>(`/api/orders/${d.orderId}/submit`, { body: { submissionId, expectedRevision: revision } });
        await save({ ...localRef.current!, pendingSubmit: null });
        setSendState("sent");
        if (mode === "owner") router.push(`/owner/orders/${d.orderId}`);
        else toast.show(`Sent to owner · Order ${orderNo(res.orderNumber)}`, "success");
      } catch (e) {
        if (e instanceof ApiError && e.isNetwork) {
          setSendState("waiting");
          return;
        }
        if ((e as { code?: string }).code === "unavailable") {
          setSendState("waiting");
          return;
        }
        await save({ ...localRef.current!, pendingSubmit: null });
        setSendState("idle");
        toast.show(errorMessage(e), "error");
      }
    },
    [mode, router, save, session.storeId, toast],
  );

  const flush = useCallback(async () => {
    if (flushing.current || !navigator.onLine || !localRef.current) return;
    flushing.current = true;
    let hadQueue = false;
    try {
      let d = localRef.current;
      if (!d.created) {
        await api("/api/orders", { body: { orderId: d.orderId } });
        d = { ...localRef.current!, created: true };
        await save(d);
      }
      while (localRef.current!.queue.length) {
        hadQueue = true;
        const q = localRef.current!.queue[0];
        try {
          await api(`/api/orders/${d.orderId}`, { method: "PATCH", body: { actionId: q.actionId, actions: q.actions } });
        } catch (e) {
          if (e instanceof ApiError && e.isNetwork) throw e;
          toast.show(`A saved change could not be applied: ${errorMessage(e)}`, "error");
        }
        await save({ ...localRef.current!, queue: localRef.current!.queue.slice(1) });
      }
      const pending = localRef.current!.pendingSubmit;
      if (pending) await doSubmit(pending.submissionId, hadQueue);
    } catch {
      if (localRef.current?.pendingSubmit) setSendState("waiting");
    } finally {
      flushing.current = false;
    }
  }, [doSubmit, save, toast]);

  // Retry on reconnect / foreground / load.
  useEffect(() => {
    if (!loaded) return;
    void flush();
    const onVisible = () => document.visibilityState === "visible" && void flush();
    window.addEventListener("online", flush);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", flush);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [loaded, flush]);

  const dispatch = useCallback(
    async (actions: OrderAction[]): Promise<ActionBatchResult | null> => {
      setBusy(true);
      try {
        await ensureOrder();
        if (localRef.current!.queue.length && navigator.onLine) await flush();
        const d = localRef.current!;
        const actionId = newId();
        if (d.created && navigator.onLine && d.queue.length === 0) {
          try {
            const res = await api<{ result: ActionBatchResult | null }>(`/api/orders/${d.orderId}`, { method: "PATCH", body: { actionId, actions } });
            report(res.result);
            return res.result;
          } catch (e) {
            if (!(e instanceof ApiError && e.isNetwork)) {
              toast.show(errorMessage(e), "error");
              return null;
            }
          }
        }
        // Offline: same engine locally (cached catalog), queued with a stable action id.
        const srv = serverRef.current;
        const base = d.queue.length || !srv ? { items: d.items, history: d.history } : { items: srv.items, history: srv.history };
        const out = applyOrderActions(base, actions, {
          catalog,
          actor: { uid: session.user!.uid, role: session.role!, displayName: session.displayName },
          actionId,
          reviewAllowed: false,
        });
        await save({ ...localRef.current!, items: out.state.items, history: out.state.history, queue: [...localRef.current!.queue, { actionId, actions }] });
        report(out.result, true);
        return out.result;
      } catch (e) {
        toast.show(errorMessage(e), "error");
        return null;
      } finally {
        setBusy(false);
      }
    },
    [catalog, ensureOrder, flush, report, save, session.displayName, session.role, session.user, toast],
  );

  const onTranscript = useCallback(
    async (text: string, source: "browser-speech" | "typed") => {
      const id = await ensureOrder();
      const d = localRef.current!;
      if (navigator.onLine && d.created && d.queue.length === 0) {
        try {
          const res = await api<{ result: ActionBatchResult | null; message?: string }>("/api/voice/transcript", {
            body: { target: "order", targetId: id, transcript: text, actionId: newId(), source },
          });
          if (!res.result) {
            toast.show(res.message ?? "No items found in that command", "info");
            return { unresolved: false };
          }
          report(res.result);
          return { unresolved: res.result.unresolved_items.length > 0 };
        } catch (e) {
          if (!(e instanceof ApiError && e.isNetwork)) {
            toast.show(errorMessage(e), "error");
            throw e;
          }
        }
      }
      // Offline typed command: the same deterministic parser runs on the device.
      const parsed = parseTranscript(text);
      if (!parsed.actions.length) {
        toast.show("No items found in that command", "info");
        return { unresolved: false };
      }
      const r = await dispatch(parsed.actions);
      return { unresolved: Boolean(r?.unresolved_items.length) };
    },
    [dispatch, ensureOrder, report, toast],
  );

  const view = useMemo(() => {
    if (!local) return { items: [] as OrderLine[], synced: true };
    if (local.queue.length || !server) return { items: local.items, synced: local.queue.length === 0 && local.created };
    return { items: server.items, synced: true };
  }, [local, server]);

  // Keep the local snapshot fresh from the server for offline continuity.
  useEffect(() => {
    if (server && localRef.current && localRef.current.queue.length === 0 && localRef.current.orderId === server.orderId) {
      void save({ ...localRef.current, items: server.items, history: server.history, created: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server?.revision]);

  async function send() {
    const d = localRef.current;
    if (!d || !view.items.length) return;
    const submissionId = d.pendingSubmit?.submissionId ?? newId();
    await save({ ...d, pendingSubmit: { submissionId } });
    if (!navigator.onLine) {
      setSendState("waiting");
      return;
    }
    await flush();
  }

  async function startNew() {
    await localStore.del(pointerKey);
    localRef.current = null;
    setLocal(null);
    setSendState("idle");
    setLastResult(null);
    router.replace(mode === "owner" ? "/owner/orders/new" : "/helper");
  }

  async function cancelOrder() {
    const d = localRef.current;
    setCancelOpen(false);
    if (!d) return;
    try {
      if (d.created) await api(`/api/orders/${d.orderId}/cancel`, { body: { reason: "Customer cancelled" } });
      await localStore.del(`${prefix}draft:${d.orderId}`);
      toast.show("Order cancelled. No stock was changed.", "info");
      await startNew();
    } catch (e) {
      toast.show(errorMessage(e), "error");
    }
  }

  if (!loaded) return <Splash label="Loading order…" />;

  const status = server?.status ?? "DRAFT";
  const editable = status === "DRAFT" || status === "RETURNED_FOR_CORRECTION";
  const estimate = estimateDraftTotal(view.items);
  const unresolvedCount = view.items.filter((l) => l.unresolved).length;
  const pendingProposals = view.items.filter((l) => l.override?.status === "PENDING").length;

  if (server && !editable) {
    return (
      <div className="flex flex-col gap-4 px-5">
        <Card className="flex flex-col items-center gap-3 text-center">
          {status === "PENDING_REVIEW" ? <CheckCircle2 className="size-12 text-meadow" aria-hidden /> : status === "FINALIZED" ? <CheckCircle2 className="size-12 text-meadow" aria-hidden /> : <CircleSlash className="size-12 text-faint" aria-hidden />}
          <div>
            <p className="text-title-3 font-semibold">{status === "PENDING_REVIEW" ? "Sent to owner" : status === "FINALIZED" ? "Bill finalized" : "Order closed"}</p>
            <p className="text-body-sm text-muted">
              Order {orderNo(server.orderNumber)} · {server.itemCount} items · <Money paise={server.totalPaise ?? server.estimatedTotalPaise} />
            </p>
          </div>
          <StatusTag status={status} />
          {status === "PENDING_REVIEW" && <p className="text-body-sm text-ink-soft">The owner sees it in their queue now. You&apos;ll get an update here when it&apos;s billed.</p>}
          <div className="flex w-full flex-col gap-2">
            <Button block icon={<Plus className="size-5" aria-hidden />} onClick={() => void startNew()}>
              Start next order
            </Button>
            {mode === "helper" && (
              <LinkButton href={`/helper/orders/${server.orderId}`} variant="outline" block>
                View order
              </LinkButton>
            )}
            {mode === "owner" && status === "PENDING_REVIEW" && (
              <LinkButton href={`/owner/orders/${server.orderId}`} variant="outline" block>
                Review bill
              </LinkButton>
            )}
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 px-5">
      {status === "RETURNED_FOR_CORRECTION" && (
        <Banner tone="warn" icon={<RotateCcw className="mt-0.5 size-4 shrink-0" aria-hidden />}>
          Returned by the owner{server?.returnNote ? `: “${server.returnNote}”` : ""}. Fix the order and send it again.
        </Banner>
      )}
      {live.error && local?.created && <Banner tone="error">{live.error}</Banner>}

      <Card className="pt-6">
        <VoicePanel
          target="order"
          ensureTarget={async () => {
            const id = await ensureOrder();
            if (!localRef.current?.created) throw new ApiError("NETWORK", "Offline", 0);
            return id;
          }}
          onTranscript={onTranscript}
          disabled={!online}
          disabledReason="Voice needs a connection. Type commands or add items manually — they're saved on this device."
          lastHeard={server?.lastHeard?.text ?? null}
          examples={EXAMPLES}
        />
      </Card>

      <section aria-labelledby="draft-heading" className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 id="draft-heading" className="text-title-3 font-semibold">
            {server ? `Order ${orderNo(server.orderNumber)}` : "Current order"}
          </h2>
          <Button variant="soft" size="sm" icon={<Plus className="size-4" aria-hidden />} onClick={() => setPickerOpen(true)}>
            Add item
          </Button>
        </div>
        {lastResult && lastResult.messages.length > 0 && (
          <p className="text-body-sm text-ink-soft" aria-live="polite">
            {lastResult.messages.slice(-3).join(" · ")}
          </p>
        )}
        {view.items.length === 0 ? (
          <EmptyState icon={<ShoppingBasket className="size-6" aria-hidden />} title="No items yet" body="Speak the customer's list, type a command, or add items manually." />
        ) : (
          <ul className="flex flex-col gap-3">
            {view.items.map((line) => (
              <LineCard key={line.lineId} line={line} mode="draft" role={session.role ?? "HELPER"} busy={busy} onAction={(a) => void dispatch(a)} />
            ))}
          </ul>
        )}
        {view.items.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" disabled={busy || !(server?.history?.length || local?.history.length)} onClick={() => void dispatch([{ type: "undo" }])}>
              Undo last change
            </Button>
            <Button variant="ghost" size="sm" className="text-coral-text" onClick={() => setCancelOpen(true)}>
              Cancel order
            </Button>
          </div>
        )}
      </section>

      {/* Bottom action bar */}
      <div className="sticky bottom-[calc(var(--dock-height)+24px+env(safe-area-inset-bottom,0px))] z-20 rounded-card border border-hairline bg-surface/95 p-4 shadow-lg backdrop-blur-xl">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-caption text-muted">Estimated total</p>
            <Money paise={estimate} className="text-price font-bold" />
            <p className="text-caption text-muted" aria-live="polite">
              {sendState === "waiting"
                ? "Waiting to sync — will send when online"
                : sendState === "sending"
                  ? "Sending…"
                  : !view.synced
                    ? "Saved on this device"
                    : unresolvedCount
                      ? `${unresolvedCount} ${unresolvedCount > 1 ? "items need" : "item needs"} attention`
                      : pendingProposals
                        ? "Price proposal needs owner approval"
                        : "Catalog prices · owner confirms the bill"}
            </p>
          </div>
          <Button
            onClick={() => void send()}
            loading={sendState === "sending"}
            disabled={!view.items.length || busy || sendState === "sending"}
            icon={mode === "helper" ? <Send className="size-4" aria-hidden /> : undefined}
          >
            {sendState === "waiting" ? "Retry send" : mode === "helper" ? "Send to owner" : "Review & bill"}
          </Button>
        </div>
      </div>

      <ProductPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        catalog={catalog}
        cached={cached}
        onAdd={(productId, quantity, unit) => void dispatch([{ type: "add_product", productId, quantity, unit }])}
      />
      <Sheet
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel this order?"
        footer={
          <div className="flex gap-2">
            <Button variant="outline" block onClick={() => setCancelOpen(false)}>
              Keep order
            </Button>
            <Button variant="danger" block onClick={() => void cancelOrder()}>
              Cancel order
            </Button>
          </div>
        }
      >
        <p className="text-body-sm text-ink-soft">The order is marked cancelled. No bill is created and inventory is not changed.</p>
      </Sheet>
    </div>
  );
}

export function OrderComposer({ mode }: { mode: "helper" | "owner" }) {
  return (
    <Suspense fallback={<Splash />}>
      <Composer mode={mode} />
    </Suspense>
  );
}
