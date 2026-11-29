// Runtime configuration. Read at request time (dynamic env lookups are never
// inlined by the bundler), so one Docker image serves demo and live mode.

export type AppMode = "demo" | "live";
export type VoiceProvider = "bolna" | "browser";

const env = (name: string): string | undefined => {
  const value = process.env[name];
  return value === undefined || value === "" ? undefined : value;
};

const intEnv = (name: string, fallback: number, min: number, max: number) => {
  const raw = Number(env(name));
  return Number.isFinite(raw) ? Math.min(max, Math.max(min, Math.trunc(raw))) : fallback;
};

export const DEMO_PROJECT_ID = "demo-bolocart";

export interface ServerConfig {
  mode: AppMode;
  projectId: string;
  errors: string[];
  firebaseAdmin: { clientEmail?: string; privateKey?: string };
  emulators: { firestore?: string; auth?: string };
  voice: {
    provider: VoiceProvider;
    bolna: { apiKey: string; agentId: string; baseUrl: string; toolSecret: string; callbackBaseUrl?: string } | null;
    maxSessionSeconds: number;
    idleTimeoutSeconds: number;
    dailySessionLimit: number;
  };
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

  const bolnaKey = env("BOLNA_API_KEY");
  const bolnaAgent = env("BOLNA_AGENT_ID");
  const toolSecret = env("BOLNA_TOOL_AUTH_SECRET");
  const requested = (env("VOICE_PROVIDER") ?? "auto").toLowerCase();
  let provider: VoiceProvider = "browser";
  let bolna: ServerConfig["voice"]["bolna"] = null;
  const bolnaComplete = Boolean(bolnaKey && bolnaAgent && toolSecret);
  if (requested === "bolna" || (requested === "auto" && bolnaComplete)) {
    if (!bolnaComplete) {
      errors.push("VOICE_PROVIDER=bolna requires BOLNA_API_KEY, BOLNA_AGENT_ID and BOLNA_TOOL_AUTH_SECRET");
    } else if ((toolSecret ?? "").length < 24) {
      errors.push("BOLNA_TOOL_AUTH_SECRET must be at least 24 characters");
    } else {
      provider = "bolna";
      bolna = {
        apiKey: bolnaKey!,
        agentId: bolnaAgent!,
        toolSecret: toolSecret!,
        baseUrl: (env("BOLNA_API_BASE_URL") ?? "https://api.bolna.ai").replace(/\/$/, ""),
        callbackBaseUrl: env("BOLNA_CALLBACK_BASE_URL"),
      };
    }
  } else if (requested !== "auto" && requested !== "browser") {
    errors.push(`VOICE_PROVIDER must be auto, bolna or browser (got "${requested}")`);
  }

  cached = {
    mode,
    projectId,
    errors,
    firebaseAdmin: { clientEmail: env("FIREBASE_CLIENT_EMAIL"), privateKey: env("FIREBASE_PRIVATE_KEY")?.replace(/\\n/g, "\n") },
    emulators,
    voice: {
      provider,
      bolna,
      maxSessionSeconds: intEnv("VOICE_MAX_SESSION_SECONDS", 90, 15, 600),
      idleTimeoutSeconds: intEnv("VOICE_IDLE_TIMEOUT_SECONDS", 20, 5, 120),
      dailySessionLimit: intEnv("VOICE_DAILY_SESSION_LIMIT", 100, 1, 10_000),
    },
  };
  return cached;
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
  voice: { provider: VoiceProvider; maxSessionSeconds: number; idleTimeoutSeconds: number };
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
      maxSessionSeconds: cfg.voice.maxSessionSeconds,
      idleTimeoutSeconds: cfg.voice.idleTimeoutSeconds,
    },
  };
}
