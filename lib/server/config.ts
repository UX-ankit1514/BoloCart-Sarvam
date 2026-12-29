// Runtime configuration. Read at request time (dynamic env lookups are never
// inlined by the bundler), so one Docker image serves demo and live mode.

export type AppMode = "demo" | "live";
export type VoiceProvider = "sarvam" | "browser";
export const CHAT_MODELS = ["sarvam-105b-conversations", "sarvam-105b"] as const;
export type ChatModel = (typeof CHAT_MODELS)[number];

const env = (name: string): string | undefined => {
  const value = process.env[name];
  return value === undefined || value === "" ? undefined : value;
};

const intEnv = (name: string, fallback: number, min: number, max: number) => {
  const raw = Number(env(name));
  return Number.isFinite(raw) ? Math.min(max, Math.max(min, Math.trunc(raw))) : fallback;
};

export const DEMO_PROJECT_ID = "demo-bolocart";
const SARVAM_BASE_URL = "https://api.sarvam.ai";

export interface ServerConfig {
  mode: AppMode;
  projectId: string;
  errors: string[];
  firebaseAdmin: { clientEmail?: string; privateKey?: string };
  emulators: { firestore?: string; auth?: string };
  voice: {
    provider: VoiceProvider;
    sarvam: { apiKey: string; baseUrl: string; chatModel: ChatModel; fixture: boolean } | null;
    maxRecordingSeconds: number;
    dailyTurnLimit: number;
    dailySecondsLimit: number;
  };
  /** Safe to log: explains settings that are present but not used. Never contains values. */
  notices: string[];
}

let cached: ServerConfig | null = null;

export function getServerConfig(): ServerConfig {
  if (cached) return cached;
  const errors: string[] = [];
  const modeRaw = (env("APP_MODE") ?? "demo").toLowerCase();
  const mode: AppMode = modeRaw === "live" ? "live" : "demo";
  if (modeRaw !== "demo" && modeRaw !== "live") errors.push(`APP_MODE must be "demo" or "live" (got "${modeRaw}")`);

  let projectId: string;
  const emulators: ServerConfig["emulators"] = {};
  if (mode === "demo") {
    projectId = env("FIREBASE_PROJECT_ID") ?? DEMO_PROJECT_ID;
    if (!projectId.startsWith("demo-")) errors.push("Demo mode must use an emulator-only project id starting with demo-");
    // Default to local emulators so `npm run dev:demo` works without extra env.
    emulators.firestore = env("FIRESTORE_EMULATOR_HOST") ?? "127.0.0.1:8080";
    emulators.auth = env("FIREBASE_AUTH_EMULATOR_HOST") ?? "127.0.0.1:9099";
    process.env.FIRESTORE_EMULATOR_HOST = emulators.firestore;
    process.env.FIREBASE_AUTH_EMULATOR_HOST = emulators.auth;
    // No Google Cloud credentials are needed against emulators; skip the metadata-server probe.
    process.env.METADATA_SERVER_DETECTION ??= "none";
  } else {
    projectId = env("FIREBASE_PROJECT_ID") ?? "";
    if (!projectId) errors.push("FIREBASE_PROJECT_ID is required in live mode");
    if (env("FIRESTORE_EMULATOR_HOST") || env("FIREBASE_AUTH_EMULATOR_HOST")) {
      errors.push("Emulator hosts must not be set in live mode");
    }
    for (const name of ["NEXT_PUBLIC_FIREBASE_API_KEY", "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", "NEXT_PUBLIC_FIREBASE_PROJECT_ID", "NEXT_PUBLIC_FIREBASE_APP_ID"]) {
      if (!env(name)) errors.push(`${name} is required in live mode`);
    }
    const hasExplicit = env("FIREBASE_CLIENT_EMAIL") || env("FIREBASE_PRIVATE_KEY");
    if (hasExplicit && !(env("FIREBASE_CLIENT_EMAIL") && env("FIREBASE_PRIVATE_KEY"))) {
      errors.push("Set both FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY, or neither (Application Default Credentials)");
    }
  }

  // Voice is chosen explicitly. A key on its own never switches on a paid service, and a paid
  // provider that is misconfigured is an error, not a quiet fallback to something else.
  const notices: string[] = [];
  const requested = (env("VOICE_PROVIDER") ?? "auto").toLowerCase();
  const apiKey = env("SARVAM_API_KEY");
  let provider: VoiceProvider = "browser";
  let sarvam: ServerConfig["voice"]["sarvam"] = null;
  if (requested === "sarvam") {
    const baseUrl = (env("SARVAM_API_BASE_URL") ?? SARVAM_BASE_URL).replace(/\/$/, "");
    const fixture = isLoopback(baseUrl);
    const chatModel = env("SARVAM_CHAT_MODEL") ?? CHAT_MODELS[0];
    if (!apiKey) errors.push("VOICE_PROVIDER=sarvam requires SARVAM_API_KEY");
    else if (baseUrl !== SARVAM_BASE_URL && !(fixture && mode === "demo")) errors.push("SARVAM_API_BASE_URL may only point to a local test server, and only in demo mode");
    else if (!(CHAT_MODELS as readonly string[]).includes(chatModel)) errors.push(`SARVAM_CHAT_MODEL must be one of ${CHAT_MODELS.join(", ")}`);
    else {
      provider = "sarvam";
      sarvam = { apiKey, baseUrl, chatModel: chatModel as ChatModel, fixture };
    }
  } else if (requested === "bolna") {
    errors.push("VOICE_PROVIDER=bolna is no longer supported. Use sarvam (direct Sarvam APIs) or browser (free demo voice)");
  } else if (requested !== "auto" && requested !== "browser") {
    errors.push(`VOICE_PROVIDER must be sarvam or browser (got "${requested}")`);
  } else if (apiKey) {
    notices.push("SARVAM_API_KEY is set but unused: set VOICE_PROVIDER=sarvam to turn on Sarvam voice");
  }
  if (["BOLNA_API_KEY", "BOLNA_AGENT_ID", "BOLNA_TOOL_AUTH_SECRET"].some((n) => env(n))) {
    notices.push("BOLNA_* settings are ignored: the Bolna integration was removed");
  }

  cached = {
    mode,
    projectId,
    errors,
    firebaseAdmin: { clientEmail: env("FIREBASE_CLIENT_EMAIL"), privateKey: env("FIREBASE_PRIVATE_KEY")?.replace(/\\n/g, "\n") },
    emulators,
    voice: {
      provider,
      sarvam,
      // Saaras REST accepts at most 30 s per request; stay clear of the edge.
      maxRecordingSeconds: intEnv("VOICE_MAX_RECORDING_SECONDS", 25, 5, 28),
      dailyTurnLimit: intEnv("VOICE_DAILY_TURN_LIMIT", 300, 1, 10_000),
      dailySecondsLimit: intEnv("VOICE_DAILY_SECONDS_LIMIT", 3600, 30, 86_400),
    },
    notices,
  };
  return cached;
}

function isLoopback(url: string): boolean {
  try {
    return ["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

/** Test hook. */
export function resetServerConfig() {
  cached = null;
}

export interface PublicConfig {
  mode: AppMode;
  configErrors: string[];
  firebase: { apiKey: string; authDomain: string; projectId: string; appId: string };
  emulator: { host: string | null; authPort: number; firestorePort: number } | null;
  /** `fixture` = scripted replies from a local test server, never presented as live Sarvam. */
  voice: { provider: VoiceProvider; fixture: boolean; maxRecordingSeconds: number };
  /** The practice order exists only in the emulator demo with the free voice, and never on a misconfigured server. */
  practice: boolean;
}

/** Values safe to send to the browser (Firebase web config is public by design). */
export function getPublicConfig(): PublicConfig {
  const cfg = getServerConfig();
  const demo = cfg.mode === "demo";
  return {
    mode: cfg.mode,
    configErrors: cfg.errors,
    firebase: demo
      ? { apiKey: "demo-api-key", authDomain: `${cfg.projectId}.firebaseapp.com`, projectId: cfg.projectId, appId: "demo-app" }
      : {
          apiKey: env("NEXT_PUBLIC_FIREBASE_API_KEY") ?? "",
          authDomain: env("NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN") ?? "",
          projectId: env("NEXT_PUBLIC_FIREBASE_PROJECT_ID") ?? "",
          appId: env("NEXT_PUBLIC_FIREBASE_APP_ID") ?? "",
        },
    emulator: demo
      ? {
          host: env("EMULATOR_PUBLIC_HOST") ?? null,
          authPort: intEnv("AUTH_EMULATOR_PUBLIC_PORT", 9099, 1, 65535),
          firestorePort: intEnv("FIRESTORE_EMULATOR_PUBLIC_PORT", 8080, 1, 65535),
        }
      : null,
    voice: {
      provider: cfg.voice.provider,
      fixture: Boolean(cfg.voice.sarvam?.fixture),
      maxRecordingSeconds: cfg.voice.maxRecordingSeconds,
    },
    practice: demo && cfg.voice.provider === "browser" && cfg.errors.length === 0,
  };
}
