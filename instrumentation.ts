// Runs once when the Next.js server starts. In demo mode it seeds the emulators
// in the background (idempotent); /api/health reports when seeding is ready.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { getServerConfig } = await import("./lib/server/config");
    const cfg = getServerConfig();
    for (const notice of cfg.notices) console.warn(JSON.stringify({ level: "warn", msg: notice }));
    if (cfg.errors.length) {
      console.error(JSON.stringify({ level: "error", msg: "configuration invalid", errors: cfg.errors }));
      return;
    }
    if (cfg.mode === "demo" && process.env.DEMO_SEED !== "off") {
      const { startDemoSeed } = await import("./lib/server/demo/seed");
      startDemoSeed();
    }
  }
}
