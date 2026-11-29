import { AppShell } from "@/components/shell";

export default function HelperLayout({ children }: { children: React.ReactNode }) {
  return <AppShell role="HELPER">{children}</AppShell>;
}
