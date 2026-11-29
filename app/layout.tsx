import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import "@fontsource-variable/inter";
import "./globals.css";
import { Providers } from "@/components/providers";
import { getPublicConfig } from "@/lib/server/config";

export const metadata: Metadata = {
  title: "BoloCart — Speak. Bill. Manage.",
  description: "Voice-first billing and inventory for Indian kirana stores.",
  applicationName: "BoloCart",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#C9E8FF" }, { color: "#C9E8FF" }],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Read runtime configuration per request so one image serves demo and live mode.
  await connection();
  const config = getPublicConfig();
  return (
    <html lang="en" className="antialiased">
      <body className="min-h-dvh bg-canvas text-ink">
        <Providers config={config}>{children}</Providers>
      </body>
    </html>
  );
}
