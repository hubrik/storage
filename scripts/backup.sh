#!/usr/bin/env bash
# An off-site copy of a hosted project: the whole database and every photo. Supabase's own daily
# backups do not include photos, and are deleted with the project.
#
#   BACKUP_DB_URL=... BACKUP_DIR=... scripts/backup.sh
#
# BACKUP_DB_URL   the session pooler connection string (Supabase → Connect)
# BACKUP_DIR      a folder on an encrypted disk that is not in this repository
# RCLONE_REMOTE   the rclone remote for Supabase Storage (default: storage-prod)
#
# It only reads from the project. Copies older than 30 days are deleted, as the privacy policy says.
# Needs pg_dump 17 or newer, and rclone.
set -euo pipefail
umask 077

: "${BACKUP_DB_URL:?Set BACKUP_DB_URL}"
: "${BACKUP_DIR:?Set BACKUP_DIR}"
REMOTE="${RCLONE_REMOTE:-storage-prod}"
KEEP_DAYS=30
repo=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$BACKUP_DIR"
BACKUP_DIR=$(cd "$BACKUP_DIR" && pwd)
case "$BACKUP_DIR/" in
  "$repo"/*)
    echo "BACKUP_DIR is inside the repository. Choose another folder: backups hold customers' details."
    exit 1
    ;;
esac

stamp=$(date -u +%Y-%m-%dT%H%M%SZ)
mkdir -p "$BACKUP_DIR/database" "$BACKUP_DIR/photos" "$BACKUP_DIR/removed-photos"

echo "Database…"
dump="$BACKUP_DIR/database/$stamp.dump"
trap 'rm -f "$dump.part"' EXIT
pg_dump "$BACKUP_DB_URL" -Fc -f "$dump.part"
mv "$dump.part" "$dump"

echo "Photos…"
# A photo removed from the project moves aside here, and goes for good after 30 days. A run that
# would remove more than 200 stops instead: that looks like an accident, not an account deletion.
for bucket in item-photos listing-photos place-photos host-photos receipts; do
  rclone sync "$REMOTE:$bucket" "$BACKUP_DIR/photos/$bucket" \
    --backup-dir "$BACKUP_DIR/removed-photos/$stamp/$bucket" --max-delete 200
done

find "$BACKUP_DIR/database" -name '*.dump' -mtime +"$KEEP_DAYS" -delete
# By folder name, because a moved photo keeps its old date.
oldest=$(node -p "new Date(Date.now() - $KEEP_DAYS * 864e5).toISOString().slice(0, 10)")
for dir in "$BACKUP_DIR"/removed-photos/*/; do
  [[ -d "$dir" ]] || continue
  if [[ "$(basename "$dir")" < "$oldest" ]]; then rm -rf "$dir"; fi
done

echo "Done: $dump"
echo "Check that it restores: pnpm db:restore-check \"$dump\""
