#!/usr/bin/env bash
# Backs up the database and the uploaded files together into one folder. Usage: DATABASE_URL=... FILES_DIR=... bash server/scripts/backup.sh [target-folder]
# Run it from a schedule (cron, your host's scheduler) and copy the result off the machine. Test a restore before you rely on it.
set -euo pipefail
OUT="${1:-./backups}/$(date -u +%Y%m%dT%H%M%SZ)"; mkdir -p "$OUT"
pg_dump --format=custom --no-owner "${DATABASE_URL:?set DATABASE_URL}" > "$OUT/db.dump"
[ -d "${FILES_DIR:-}" ] && tar -C "$FILES_DIR" -czf "$OUT/files.tar.gz" . || true
( cd "$OUT" && shasum -a 256 * > SHA256SUMS )
echo "backup written to $OUT"
