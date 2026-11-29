"use client";
// Browser Firebase SDK. In demo mode it connects to the local emulators using the
// hostname the page was loaded from, so phones on the LAN reach the same emulators.
import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore, type Firestore } from "firebase/firestore";
import type { PublicConfig } from "@/lib/server/config";

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;

export function initFirebase(cfg: PublicConfig) {
  if (app) return;
  app = getApps()[0] ?? initializeApp(cfg.firebase);
  auth = getAuth(app);
  db = getFirestore(app);
  if (cfg.emulator) {
    const host = cfg.emulator.host ?? window.location.hostname;
    connectAuthEmulator(auth, `http://${host}:${cfg.emulator.authPort}`, { disableWarnings: true });
    connectFirestoreEmulator(db, host, cfg.emulator.firestorePort);
  }
}

export function clientAuth(): Auth {
  if (!auth) throw new Error("Firebase not initialized");
  return auth;
}

export function clientDb(): Firestore {
  if (!db) throw new Error("Firebase not initialized");
  return db;
}
