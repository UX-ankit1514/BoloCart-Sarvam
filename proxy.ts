// Security headers for every page and API response (PRD §24.8).
// Computed per request so the same image serves demo (emulators over http) and live mode.
import { NextResponse } from "next/server";

export function proxy() {
  const response = NextResponse.next();
  const demo = (process.env.APP_MODE ?? "demo").toLowerCase() !== "live";
  const dev = process.env.NODE_ENV !== "production";
  const connect = demo
    ? // Emulators are reached on the page's host at their own ports (http/ws).
      "'self' http: https: ws: wss:"
    : // Firebase and Google identity endpoints (https/wss). Sarvam is called by the server, never from here.
      "'self' https: wss:";
  const csp = [
    "default-src 'self'",
    // apis.google.com: Firebase Auth's loader for Google popup/redirect sign-in.
    `script-src 'self' 'unsafe-inline' https://apis.google.com${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src ${connect}`,
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    // Firebase Auth's sign-in helper iframe: the project's authDomain, or the Auth emulator (http) in demo.
    `frame-src 'self' https://*.firebaseapp.com${demo ? " http:" : ""}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("Permissions-Policy", "microphone=(self), camera=(), geolocation=(), payment=()");
  response.headers.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|icon.svg).*)"],
};
