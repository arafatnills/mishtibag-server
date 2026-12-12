#!/usr/bin/env bash
set -Eeuo pipefail

# Encrypted PostgreSQL restore script for Mishtibag
# Refuses to restore into a Neon production host unless double-confirmed.

if [[ $# -lt 2 ]]; then
  echo "Usage: $0 <backup-file.dump.age|gpg> <target-database-url> [--allow-production-confirm-i-know-what-im-doing]" >&2
  exit 1
fi

BACKUP_FILE="$1"
TARGET_DB_URL="$2"
CONFIRM_FLAG="${3:-}"

if [[ ! -f "$BACKUP_FILE" ]]; then
  echo "ERROR: Backup file not found: $BACKUP_FILE" >&2
  exit 1
fi

if [[ "$TARGET_DB_URL" == *"neon.tech"* ]]; then
  if [[ "$CONFIRM_FLAG" != "--allow-production-confirm-i-know-what-im-doing" || "${ALLOW_PRODUCTION_RESTORE:-}" != "YES_I_REALLY_MEAN_IT" ]]; then
    echo "REFUSED: Target database appears to be a Neon remote instance. Only local/scratch restores are allowed by default." >&2
    exit 1
  fi
fi

if ! command -v pg_restore >/dev/null 2>&1 || ! command -v psql >/dev/null 2>&1; then
  echo "ERROR: pg_restore and psql are required to restore a backup." >&2
  exit 1
fi

TMP_DIR="$(mktemp -d)"
chmod 700 "$TMP_DIR"
cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

if [[ -f "${BACKUP_FILE}.sha256" ]]; then
  echo "Verifying sha256 checksum..."
  (
    cd "$(dirname "$BACKUP_FILE")"
    sha256sum -c "$(basename "${BACKUP_FILE}.sha256")"
  )
fi

RAW_DUMP="$TMP_DIR/restore.dump"
if [[ "$BACKUP_FILE" == *.age ]]; then
  if ! command -v age >/dev/null 2>&1; then
    echo "ERROR: 'age' is required to decrypt .age backup files." >&2
    exit 1
  fi
  if [[ -z "${BACKUP_AGE_PRIVATE_KEY_FILE:-}" || ! -f "${BACKUP_AGE_PRIVATE_KEY_FILE}" ]]; then
    echo "ERROR: Set BACKUP_AGE_PRIVATE_KEY_FILE to a readable age identity file." >&2
    exit 1
  fi
  age --decrypt -i "$BACKUP_AGE_PRIVATE_KEY_FILE" -o "$RAW_DUMP" "$BACKUP_FILE"
elif [[ "$BACKUP_FILE" == *.gpg ]]; then
  if ! command -v gpg >/dev/null 2>&1; then
    echo "ERROR: 'gpg' is required to decrypt .gpg backup files." >&2
    exit 1
  fi
  if [[ -z "${BACKUP_PASSPHRASE:-}" ]]; then
    echo "ERROR: Set BACKUP_PASSPHRASE to decrypt .gpg backup files." >&2
    exit 1
  fi
  PASS_FILE="$TMP_DIR/passphrase"
  printf '%s' "$BACKUP_PASSPHRASE" > "$PASS_FILE"
  chmod 600 "$PASS_FILE"
  gpg --batch --yes --pinentry-mode loopback --passphrase-file "$PASS_FILE" -d -o "$RAW_DUMP" "$BACKUP_FILE"
else
  echo "ERROR: Unsupported backup file extension. Expected .dump.age or .dump.gpg" >&2
  exit 1
fi

echo "Restoring archive into target database..."
pg_restore \
  --clean \
  --if-exists \
  --no-owner \
  --no-privileges \
  --dbname="$TARGET_DB_URL" \
  "$RAW_DUMP"

echo "Checking restored row counts..."
psql "$TARGET_DB_URL" -Atc "
  SELECT 'products:' || count(*) FROM products
  UNION ALL SELECT 'orders:' || count(*) FROM orders
  UNION ALL SELECT 'users:' || count(*) FROM users;
"
echo "Restore complete."
