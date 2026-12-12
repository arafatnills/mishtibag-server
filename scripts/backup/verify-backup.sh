#!/usr/bin/env bash
set -Eeuo pipefail

# Verifies an encrypted Mishtibag backup:
# 1. Verifies sha256 checksum sidecar (if present)
# 2. Decrypts into secure mktemp dir (always cleaned up via trap)
# 3. Inspects pg_restore --list TOC for core schema tables
# 4. Optionally restores into a non-production SCRATCH_DATABASE_URL if provided

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <backup-file.dump.age|gpg> [scratch-database-url]" >&2
  exit 1
fi

BACKUP_FILE="$1"
SCRATCH_DB_URL="${2:-${SCRATCH_DATABASE_URL:-}}"

if [[ ! -f "$BACKUP_FILE" ]]; then
  echo "ERROR: Backup file not found: $BACKUP_FILE" >&2
  exit 1
fi

if [[ -n "$SCRATCH_DB_URL" && "$SCRATCH_DB_URL" == *"neon.tech"* ]]; then
  echo "REFUSED: Verification scratch database must not point to neon.tech." >&2
  exit 1
fi

TMP_DIR="$(mktemp -d)"
chmod 700 "$TMP_DIR"
cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

if [[ -f "${BACKUP_FILE}.sha256" ]]; then
  echo "Checking SHA-256 checksum..."
  (
    cd "$(dirname "$BACKUP_FILE")"
    sha256sum -c "$(basename "${BACKUP_FILE}.sha256")"
  )
fi

RAW_DUMP="$TMP_DIR/verify.dump"
if [[ "$BACKUP_FILE" == *.age ]]; then
  if ! command -v age >/dev/null 2>&1; then
    echo "ERROR: 'age' binary not found." >&2
    exit 1
  fi
  if [[ -z "${BACKUP_AGE_PRIVATE_KEY_FILE:-}" || ! -f "${BACKUP_AGE_PRIVATE_KEY_FILE}" ]]; then
    echo "ERROR: Set BACKUP_AGE_PRIVATE_KEY_FILE to verify .age backup." >&2
    exit 1
  fi
  age --decrypt -i "$BACKUP_AGE_PRIVATE_KEY_FILE" -o "$RAW_DUMP" "$BACKUP_FILE"
elif [[ "$BACKUP_FILE" == *.gpg ]]; then
  if ! command -v gpg >/dev/null 2>&1; then
    echo "ERROR: 'gpg' binary not found." >&2
    exit 1
  fi
  if [[ -z "${BACKUP_PASSPHRASE:-}" ]]; then
    echo "ERROR: Set BACKUP_PASSPHRASE to verify .gpg backup." >&2
    exit 1
  fi
  PASS_FILE="$TMP_DIR/passphrase"
  printf '%s' "$BACKUP_PASSPHRASE" > "$PASS_FILE"
  chmod 600 "$PASS_FILE"
  gpg --batch --yes --pinentry-mode loopback --passphrase-file "$PASS_FILE" -d -o "$RAW_DUMP" "$BACKUP_FILE"
else
  echo "ERROR: Unsupported backup file extension." >&2
  exit 1
fi

if ! command -v pg_restore >/dev/null 2>&1; then
  echo "ERROR: 'pg_restore' not found to inspect dump TOC." >&2
  exit 1
fi

TOC_FILE="$TMP_DIR/toc.txt"
pg_restore --list "$RAW_DUMP" > "$TOC_FILE"

for tbl in products orders users site_settings; do
  if ! grep -q "TABLE DATA public ${tbl}" "$TOC_FILE"; then
    echo "ERROR: Expected table data '${tbl}' missing from dump TOC!" >&2
    exit 1
  fi
done
echo "TOC check passed: products, orders, users, site_settings found."

if [[ -n "$SCRATCH_DB_URL" ]]; then
  if ! command -v psql >/dev/null 2>&1; then
    echo "ERROR: 'psql' required for live scratch restore check." >&2
    exit 1
  fi
  echo "Running scratch restore verification..."
  pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$SCRATCH_DB_URL" "$RAW_DUMP"
  psql "$SCRATCH_DB_URL" -Atc "
    SELECT 'products:' || count(*) FROM products
    UNION ALL SELECT 'orders:' || count(*) FROM orders
    UNION ALL SELECT 'users:' || count(*) FROM users;
  "
fi

echo "Backup verification succeeded."
