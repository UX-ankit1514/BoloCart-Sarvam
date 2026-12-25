#!/usr/bin/env node
/**
 * Runs BoloCart against LOCAL EMULATORS ONLY, whatever is in .env.
 *
 * A copied .env may hold live Firebase or provider credentials, and Next.js loads it on its own.
 * This launcher sets every such variable first (a variable that is already set wins over .env), so
 * a demo or a test can never reach a live project.
 *
 *   npm run emulators                         # terminal 1
 *   npm run demo                              # terminal 2: free demo voice, http://localhost:3000
 *   npm run demo -- --voice fixture           # scripted voice from `npm run voice:fixture`
 *   npm run demo -- --voice sarvam --key-file ../.env    # real Sarvam calls: uses your credits
 *
 * Options: --port 3000, --prod (serve the last `npm run build`), --turn-limit 50
 * --key-file reads the single SARVAM_API_KEY line and passes it to the server process. It is never printed.
 */
import { spawn } from "node:child_process";
import { cpSync, existsSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";

const { values: opt } = parseArgs({
  options: {
    port: { type: "string", default: "3000" },
    voice: { type: "string", default: "browser" },
    "key-file": { type: "string" },
    "turn-limit": { type: "string", default: "50" },
    prod: { type: "boolean", default: false },
  },
});
const stop = (message) => {
  console.error(message);
  process.exit(1);
};
if (!["browser", "fixture", "sarvam"].includes(opt.voice)) stop("--voice must be browser, fixture or sarvam");

function readKey(file) {
  if (!file) return process.env.SARVAM_API_KEY || stop("--voice sarvam needs --key-file <path> or SARVAM_API_KEY in the environment");
  if (!existsSync(file)) stop(`Key file not found: ${file}`);
  const line = readFileSync(file, "utf8").split("\n").find((l) => /^\s*(export\s+)?SARVAM_API_KEY\s*=/.test(l));
  return line?.slice(line.indexOf("=") + 1).trim().replace(/^(["'])(.*)\1$/, "$2") || stop("No SARVAM_API_KEY line in that file");
}

const firestore = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
const auth = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";
const local = /^(127\.0\.0\.1|localhost|\[::1\]):\d+$/;
if (!local.test(firestore) || !local.test(auth)) stop("Emulator hosts must be on this machine");

const blank = Object.fromEntries(
  ["NEXT_PUBLIC_FIREBASE_API_KEY", "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", "NEXT_PUBLIC_FIREBASE_PROJECT_ID", "NEXT_PUBLIC_FIREBASE_APP_ID", "FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY", "GOOGLE_APPLICATION_CREDENTIALS", "EMULATOR_PUBLIC_HOST", "DEMO_SEED",
    "BOLNA_API_KEY", "BOLNA_AGENT_ID", "BOLNA_API_BASE_URL", "BOLNA_CALLBACK_BASE_URL", "BOLNA_TOOL_AUTH_SECRET", "VERCEL_OIDC_TOKEN", "SARVAM_API_KEY", "SARVAM_API_BASE_URL"].map((name) => [name, ""]),
);
const voice = {
  browser: { VOICE_PROVIDER: "browser" },
  fixture: { VOICE_PROVIDER: "sarvam", SARVAM_API_KEY: "fixture", SARVAM_API_BASE_URL: `http://127.0.0.1:${process.env.SARVAM_FIXTURE_PORT || 4010}` },
  sarvam: { VOICE_PROVIDER: "sarvam" },
}[opt.voice];
const env = {
  ...process.env,
  ...blank,
  APP_MODE: "demo",
  FIREBASE_PROJECT_ID: "demo-bolocart",
  FIRESTORE_EMULATOR_HOST: firestore,
  FIREBASE_AUTH_EMULATOR_HOST: auth,
  FIRESTORE_EMULATOR_PUBLIC_PORT: firestore.split(":").pop(),
  AUTH_EMULATOR_PUBLIC_PORT: auth.split(":").pop(),
  VOICE_DAILY_TURN_LIMIT: opt["turn-limit"],
  ...voice,
};
if (opt.voice === "sarvam") env.SARVAM_API_KEY = readKey(opt["key-file"]);

for (const [name, host] of [["Firestore", firestore], ["Auth", auth]]) {
  await fetch(`http://${host}/`).catch(() => stop(`${name} emulator is not running on ${host}. Start it with: npm run emulators`));
}
console.log(`BoloCart demo · emulators only (${firestore}, ${auth}) · voice: ${opt.voice}${opt.voice === "sarvam" ? " (real Sarvam calls, key not shown)" : ""}`);
let command = ["node_modules/next/dist/bin/next", "dev", "-p", opt.port];
if (opt.prod) {
  // Same layout as the Dockerfile: the standalone server plus its static files.
  if (!existsSync(".next/standalone/server.js")) stop("No production build found. Run: npm run build");
  cpSync(".next/static", ".next/standalone/.next/static", { recursive: true });
  cpSync("public", ".next/standalone/public", { recursive: true });
  command = [".next/standalone/server.js"];
}
const child = spawn(process.execPath, command, { stdio: "inherit", env: { ...env, PORT: opt.port, HOSTNAME: "0.0.0.0" } });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("exit", (code) => process.exit(code ?? 0));
