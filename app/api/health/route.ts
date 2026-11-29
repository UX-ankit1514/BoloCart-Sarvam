import { getServerConfig } from "@/lib/server/config";
import { seedStatus } from "@/lib/server/demo/seed";

export const dynamic = "force-dynamic";

/** Liveness + readiness. Returns 503 when configuration is invalid or the demo seed is not ready. */
export async function GET() {
  const cfg = getServerConfig();
  const seed = seedStatus();
  const ready = cfg.errors.length === 0 && (cfg.mode === "live" || seed.status === "ready");
  return Response.json(
    {
      status: ready ? "ok" : cfg.errors.length ? "config_error" : "starting",
      mode: cfg.mode,
      voiceProvider: cfg.voice.provider,
      seed: cfg.mode === "demo" ? seed.status : "n/a",
      configErrors: cfg.errors,
      time: new Date().toISOString(),
    },
    { status: ready ? 200 : 503, headers: { "cache-control": "no-store" } },
  );
}
