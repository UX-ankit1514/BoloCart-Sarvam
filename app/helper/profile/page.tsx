"use client";
import { useState } from "react";
import { LogOut } from "lucide-react";
import { PageHeader } from "@/components/shell";
import { useSession, useToast } from "@/components/providers";
import { Button, Card, Field } from "@/components/ui";
import { api, errorMessage } from "@/lib/client/api";

export default function HelperProfile() {
  const session = useSession();
  const toast = useToast();
  const [name, setName] = useState(session.displayName);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await api("/api/me/profile", { method: "PATCH", body: { displayName: name.trim() } });
      await session.refresh();
      toast.show("Name updated", "success");
    } catch (e) {
      toast.show(errorMessage(e), "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader sky title="Profile" eyebrow={session.me?.store?.name} />
      <div className="flex flex-col gap-4 px-5">
        <Card className="flex flex-col gap-4">
          <Field label="Your name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
          <p className="text-body-sm text-muted">
            {session.user?.email} · Helper at <b className="text-ink">{session.me?.store?.name}</b>
          </p>
          <Button onClick={() => void save()} loading={busy} disabled={!name.trim() || name.trim() === session.displayName}>
            Save
          </Button>
        </Card>
        <Card className="flex flex-col gap-2 text-body-sm text-ink-soft">
          <p className="font-semibold text-ink">Privacy</p>
          <p>The mic records only while you hold a voice session. BoloCart does not store audio. Drafts on this device are cleared if your access is removed.</p>
        </Card>
        <Button variant="outline" icon={<LogOut className="size-4" aria-hidden />} onClick={() => void session.signOut()}>
          Sign out
        </Button>
      </div>
    </>
  );
}
