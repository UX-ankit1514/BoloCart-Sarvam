import { AppShell } from "@/components/shell";

export default function OwnerLayout({ children }: { children: React.ReactNode }) {
  return <AppShell role="OWNER">{children}</AppShell>;
}
