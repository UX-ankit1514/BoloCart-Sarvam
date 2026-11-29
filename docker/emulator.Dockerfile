# Firebase Auth + Firestore emulators for the default demo mode (no paid credentials).
# Node 22 + Java 21 (required by firebase-tools 15) + pinned firebase-tools.
FROM node:22-trixie-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends openjdk-21-jre-headless curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

ENV FIREBASE_TOOLS_VERSION=15.37.0 \
    FIREBASE_CLI_EXPERIMENTS="" \
    CI=true
RUN npm install -g firebase-tools@${FIREBASE_TOOLS_VERSION} --no-audit --no-fund \
 && firebase setup:emulators:firestore \
 && firebase setup:emulators:ui

WORKDIR /srv/firebase
COPY firebase.json firestore.rules firestore.indexes.json ./
COPY docker/emulator-entrypoint.sh /usr/local/bin/emulator-entrypoint.sh
RUN chmod +x /usr/local/bin/emulator-entrypoint.sh && mkdir -p /data

EXPOSE 4000 4400 8080 9099
HEALTHCHECK --interval=5s --timeout=3s --start-period=20s --retries=40 \
  CMD curl -sf http://127.0.0.1:4400/emulators >/dev/null || exit 1
ENTRYPOINT ["/usr/local/bin/emulator-entrypoint.sh"]
