#!/bin/sh
# Starts the emulators. Data persists in /data/export (a Docker volume): it is
# imported when present and exported on shutdown (compose sends SIGINT).
set -e
PROJECT="${FIREBASE_PROJECT_ID:-demo-bolocart}"
EXPORT_DIR=/data/export
set -- --project "$PROJECT" --only auth,firestore --export-on-exit="$EXPORT_DIR"
if [ -f "$EXPORT_DIR/firebase-export-metadata.json" ]; then
  echo "Importing persisted emulator data from $EXPORT_DIR"
  set -- "$@" --import="$EXPORT_DIR"
fi
exec firebase emulators:start "$@"
