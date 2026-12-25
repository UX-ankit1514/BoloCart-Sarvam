"use client";
import { useState } from "react";
import { collection, query } from "firebase/firestore";
import { Copy, KeyRound, RefreshCw, Users } from "lucide-react";
import { PageHeader } from "@/components/shell";
import { useSession, useToast } from "@/components/providers";
import { Button, Card, cx, Sheet, Skeleton } from "@/components/ui";
import { api, errorMessage } from "@/lib/client/api";
import { clientDb } from "@/lib/client/firebase";
import { useDocLive, useNow, useQueryLive } from "@/lib/client/hooks";
import type { MemberView } from "@/lib/client/types";

interface InviteView {
  code: string;
  status: "ACTIVE" | "USED" | "REVOKED";
  expiresAt: number;
}

export default function TeamPage() {
  const session = useSession();
  const toast = useToast();
  const sid = session.storeId!;
  const members = useQueryLive<MemberView>(`members:${sid}`, () => query(collection(clientDb(), `stores/${sid}/members`)));
  const invite = useDocLive<InviteView>(`stores/${sid}/settings/invite`);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<MemberView | null>(null);
  const now = useNow(60_000);

  const active = invite.data && invite.data.status === "ACTIVE" && invite.data.expiresAt > now;
  const hoursLeft = invite.data ? Math.max(0, Math.round((invite.data.expiresAt - now) / 3600_000)) : 0;
  const sorted = [...members.data].sort((a, b) => (a.role === b.role ? a.displayName.localeCompare(b.displayName) : a.role === "OWNER" ? -1 : 1));

  async function generate() {
    setBusy(true);
    try {
      await api("/api/team/invite", { body: { expiresInHours: 24 } });
      toast.show("New invitation code created. The previous code no longer works.", "success");
    } catch (e) {
      toast.show(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }
  async function revokeCode() {
    setBusy(true);
    try {
      await api("/api/team/invite/revoke", { body: {} });
      toast.show("Invitation code revoked", "info");
    } catch (e) {
      toast.show(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }
  async function removeMember() {
    if (!removing) return;
    setBusy(true);
    try {
      await api("/api/team/revoke", { body: { uid: removing.userId } });
      toast.show(`${removing.displayName} can no longer access the store`, "info");
      setRemoving(null);
    } catch (e) {
      toast.show(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }
  async function copy() {
    if (!invite.data) return;
    try {
      await navigator.clipboard.writeText(invite.data.code);
      toast.show("Code copied", "success");
    } catch {
      toast.show("Copy isn't available — read the code out instead", "error");
    }
  }

  return (
    <>
      <PageHeader sky title="Manage your team" eyebrow={session.me?.store?.name} />
      <div className="flex flex-col gap-4 px-5">
        <Card className="p-0">
          {members.loading && <Skeleton className="m-5 h-16" />}
          <ul className="divide-y divide-hairline">
            {sorted.map((m) => (
              <li key={m.userId} className="flex items-center gap-3 px-5 py-4">
                <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-sky-100 text-headline font-semibold text-sky-800" aria-hidden>
                  {m.displayName.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-headline font-semibold">{m.displayName}{m.userId === session.user?.uid ? " (you)" : ""}</p>
                  <p className="text-body-sm text-muted">{m.role === "OWNER" ? "Owner" : "Helper"}</p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span className={cx("text-body-sm font-semibold", m.status === "ACTIVE" ? "text-meadow-text" : "text-faint")}>{m.status === "ACTIVE" ? "Active" : "Removed"}</span>
                  {m.role === "HELPER" && m.status === "ACTIVE" && (
                    <button onClick={() => setRemoving(m)} className="-mr-2 inline-flex min-h-11 items-center px-2 text-body-sm font-semibold text-coral-text underline-offset-2 hover:underline">
                      Remove access
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card className="flex flex-col items-center gap-3 bg-surface-soft text-center">
          <p className="text-body-sm text-muted">Store invitation code</p>
          {invite.loading ? (
            <Skeleton className="h-12 w-40" />
          ) : active ? (
            <>
              <p className="tnum select-all text-display font-bold tracking-[0.12em]" aria-label={`Invitation code ${invite.data!.code.split("").join(" ")}`}>
                {invite.data!.code}
              </p>
              <Button variant="outline" size="md" icon={<Copy className="size-4" aria-hidden />} onClick={() => void copy()}>
                Copy code
              </Button>
              <p className="text-caption text-muted">Expires in {hoursLeft > 48 ? `${Math.round(hoursLeft / 24)} days` : `${hoursLeft} h`} · single use · helper role only</p>
              <div className="flex gap-2">
                <Button variant="ghost" size="sm" icon={<RefreshCw className="size-4" aria-hidden />} loading={busy} onClick={() => void generate()}>
                  Generate new code
                </Button>
                <Button variant="ghost" size="sm" className="text-coral-text" disabled={busy} onClick={() => void revokeCode()}>
                  Revoke code
                </Button>
              </div>
            </>
          ) : (
            <>
              <KeyRound className="size-8 text-sky-500" aria-hidden />
              <p className="text-body-sm text-ink-soft">
                {invite.data?.status === "USED" ? "The last code was used." : invite.data?.status === "REVOKED" ? "The last code was revoked." : invite.data ? "The last code expired." : "No active code."} Create one for each new helper.
              </p>
              <Button loading={busy} icon={<Users className="size-4" aria-hidden />} onClick={() => void generate()}>
                Invite helper
              </Button>
            </>
          )}
        </Card>
        <p className="text-caption text-muted">Helpers sign up, choose “Join with an invitation code” and enter this code. Codes are random, expire after 24 hours, work once and are rate-limited against guessing.</p>
      </div>

      <Sheet
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        title={`Remove ${removing?.displayName ?? ""}?`}
        footer={
          <div className="flex gap-2">
            <Button variant="outline" block onClick={() => setRemoving(null)}>Keep</Button>
            <Button variant="danger" block loading={busy} onClick={() => void removeMember()}>Remove access</Button>
          </div>
        }
      >
        <p className="text-body-sm text-ink-soft">They are signed out of the store immediately: new requests, voice sessions and queued sends are rejected. Their past orders stay in your records.</p>
      </Sheet>
    </>
  );
}
