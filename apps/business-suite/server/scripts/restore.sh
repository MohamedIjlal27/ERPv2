#!/usr/bin/env bash
# Restores a backup made by backup.sh into an EMPTY database. Usage: DATABASE_URL=... FILES_DIR=... bash server/scripts/restore.sh <backup-folder>
set -euo pipefail
B="${1:?backup folder}"; ( cd "$B" && shasum -a 256 -c SHA256SUMS )
pg_restore --no-owner --exit-on-error -d "${DATABASE_URL:?set DATABASE_URL}" "$B/db.dump"
[ -f "$B/files.tar.gz" ] && { mkdir -p "${FILES_DIR:?set FILES_DIR}"; tar -C "$FILES_DIR" -xzf "$B/files.tar.gz"; } || true
echo "restored from $B"
