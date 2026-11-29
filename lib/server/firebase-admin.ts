// Firebase Admin SDK — server only. Admin access BYPASSES security rules, so
// every service that uses it performs explicit authorization first.
import { applicationDefault, cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { AppError } from "./errors";
import { getServerConfig } from "./config";

let app: App | null = null;
let db: Firestore | null = null;

function getApp(): App {
  if (app) return app;
  const cfg = getServerConfig();
  if (cfg.errors.length) {
    throw new AppError("CONFIG_ERROR", "Server configuration is invalid. See /api/health for details.");
  }
  const existing = getApps()[0];
  if (existing) {
    app = existing;
    return app;
  }
  if (cfg.mode === "demo") {
    app = initializeApp({ projectId: cfg.projectId });
  } else if (cfg.firebaseAdmin.clientEmail && cfg.firebaseAdmin.privateKey) {
    app = initializeApp({
      projectId: cfg.projectId,
      credential: cert({ projectId: cfg.projectId, clientEmail: cfg.firebaseAdmin.clientEmail, privateKey: cfg.firebaseAdmin.privateKey }),
    });
  } else {
    app = initializeApp({ projectId: cfg.projectId, credential: applicationDefault() });
  }
  return app;
}

// Cached on globalThis: dev reloads re-evaluate this module but reuse the SDK instance,
// and Firestore#settings() may only be called once per instance.
const g = globalThis as typeof globalThis & { __bolocartDb?: Firestore };

export function adminDb(): Firestore {
  if (db) return db;
  if (!g.__bolocartDb) {
    const instance = getFirestore(getApp());
    try {
      instance.settings({ ignoreUndefinedProperties: true });
    } catch {
      /* already configured by another module graph in this process */
    }
    g.__bolocartDb = instance;
  }
  db = g.__bolocartDb;
  return db;
}

export function adminAuth(): Auth {
  return getAuth(getApp());
}
