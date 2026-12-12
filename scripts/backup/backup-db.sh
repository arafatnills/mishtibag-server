#!/usr/bin/env bash
set -Eeuo pipefail

# Encrypted PostgreSQL backup script for Mishtibag (Neon PostgreSQL)
# - Derives unpooled Neon connection URL by stripping "-pooler" only in host
# - Encrypts with age (preferred when BACKUP_AGE_PUBLIC_KEY + age binary exist)
#   or falls back to gpg AES256 symmetric encryption with BACKUP_PASSPHRASE
# - Never leaves unencrypted dumps behind on disk
# - Keeps 7 daily backups + 4 weekly (Sunday) backups

SOURCE="manual"
OUTPUT_DIR="${BACKUP_DIR:-./backups}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --source)
      SOURCE="${2:-manual}"
      shift 2
      ;;
    --output-dir)
      OUTPUT_DIR="${2:-./backups}"
      shift 2
      ;;
    *)
      echo "Unknown argument: $1" >&2
      exit 1
      ;;
  esac
done

TMP_DIR=""
cleanup() {
  if [[ -n "$TMP_DIR" && -d "$TMP_DIR" ]]; then
    rm -rf "$TMP_DIR"
  fi
}

send_heartbeat() {
  local hb_status="$1"
  local hb_size="${2:-0}"
  if [[ -z "${BACKUP_HEARTBEAT_URL:-}" || -z "${BACKUP_HEARTBEAT_TOKEN:-}" ]]; then
    return 0
  fi
  if ! command -v curl >/dev/null 2>&1; then
    return 0
  fi
  local payload
  payload=$(printf '{"status":"%s","sizeBytes":%s,"source":"%s"}' "$hb_status" "$hb_size" "$SOURCE")
  curl -sS --max-time 10 -o /dev/null \
    -X POST "${BACKUP_HEARTBEAT_URL}" \
    -H "Authorization: Bearer ${BACKUP_HEARTBEAT_TOKEN}" \
    -H "Content-Type: application/json" \
    -d "$payload" || true
}

on_error() {
  local exit_code=$?
  send_heartbeat "FAILED" 0
  cleanup
  exit "$exit_code"
}

trap on_error ERR
trap cleanup EXIT

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "ERROR: DATABASE_URL environment variable is required." >&2
  exit 1
fi

if ! command -v pg_dump >/dev/null 2>&1; then
  echo "ERROR: pg_dump not found. Install PostgreSQL client tools (e.g. postgresql-client-18)." >&2
  exit 1
fi

derive_unpooled_url() {
  local raw_url="$1"
  if command -v python3 >/dev/null 2>&1; then
    python3 -c '
import sys, urllib.parse
u = urllib.parse.urlsplit(sys.argv[1])
host = u.hostname or ""
if "-pooler." in host:
    new_host = host.replace("-pooler.", ".", 1)
    netloc = u.netloc.replace(host, new_host, 1)
    u = u._replace(netloc=netloc)
print(urllib.parse.urlunsplit(u))
' "$raw_url"
  elif command -v node >/dev/null 2>&1; then
    node -e '
const u = new URL(process.argv[1]);
if (u.hostname.includes("-pooler.")) {
  u.hostname = u.hostname.replace("-pooler.", ".");
}
console.log(u.toString());
' "$raw_url"
  else
    # Fallback sed only replaces "-pooler." immediately before domain suffix
    printf '%s\n' "$raw_url" | sed -E 's/@([^:/@]+)-pooler\./@\1./'
  fi
}

UNPOOLED_URL="$(derive_unpooled_url "$DATABASE_URL")"
if [[ -z "$UNPOOLED_URL" ]]; then
  echo "ERROR: Failed to derive unpooled database URL." >&2
  exit 1
fi

mkdir -p "$OUTPUT_DIR"
chmod 700 "$OUTPUT_DIR"

TMP_DIR="$(mktemp -d)"
chmod 700 "$TMP_DIR"

STAMP="$(TZ=Asia/Dhaka date +%Y-%m-%d_%H%M%S)"
DAY_OF_WEEK="$(TZ=Asia/Dhaka date +%u)" # 7 = Sunday
RAW_DUMP="$TMP_DIR/mishtibag_${STAMP}.dump"

echo "Running pg_dump (custom compressed format)..."
PGCONNECT_TIMEOUT=30 pg_dump \
  --format=custom \
  --compress=6 \
  --no-owner \
  --no-privileges \
  --dbname="$UNPOOLED_URL" \
  --file="$RAW_DUMP"

ENCRYPTED_NAME=""
if command -v age >/dev/null 2>&1 && [[ -n "${BACKUP_AGE_PUBLIC_KEY:-}" ]]; then
  ENCRYPTED_NAME="mishtibag_${STAMP}.dump.age"
  age -r "$BACKUP_AGE_PUBLIC_KEY" -o "$OUTPUT_DIR/$ENCRYPTED_NAME" "$RAW_DUMP"
  echo "Encrypted backup with age: $OUTPUT_DIR/$ENCRYPTED_NAME"
elif command -v gpg >/dev/null 2>&1 && [[ -n "${BACKUP_PASSPHRASE:-}" ]]; then
  ENCRYPTED_NAME="mishtibag_${STAMP}.dump.gpg"
  PASS_FILE="$TMP_DIR/passphrase"
  printf '%s' "$BACKUP_PASSPHRASE" > "$PASS_FILE"
  chmod 600 "$PASS_FILE"
  gpg --batch --yes --pinentry-mode loopback \
    --passphrase-file "$PASS_FILE" \
    --symmetric --cipher-algo AES256 \
    -o "$OUTPUT_DIR/$ENCRYPTED_NAME" "$RAW_DUMP"
  echo "Encrypted backup with GPG AES256 fallback: $OUTPUT_DIR/$ENCRYPTED_NAME"
else
  echo "ERROR: No encryption method available. Install 'age' + set BACKUP_AGE_PUBLIC_KEY, or install 'gpg' + set BACKUP_PASSPHRASE." >&2
  exit 1
fi

rm -f "$RAW_DUMP"
chmod 600 "$OUTPUT_DIR/$ENCRYPTED_NAME"

(
  cd "$OUTPUT_DIR"
  sha256sum "$ENCRYPTED_NAME" > "${ENCRYPTED_NAME}.sha256"
)

if [[ "$DAY_OF_WEEK" == "7" ]]; then
  WEEKLY_NAME="weekly_${ENCRYPTED_NAME}"
  cp "$OUTPUT_DIR/$ENCRYPTED_NAME" "$OUTPUT_DIR/$WEEKLY_NAME"
  (
    cd "$OUTPUT_DIR"
    sha256sum "$WEEKLY_NAME" > "${WEEKLY_NAME}.sha256"
  )
fi

# Retain last 7 daily backups
DAILY_FILES=$(find "$OUTPUT_DIR" -maxdepth 1 -type f \( -name 'mishtibag_*.dump.age' -o -name 'mishtibag_*.dump.gpg' \) | sort -r)
COUNT=0
while IFS= read -r f; do
  [[ -z "$f" ]] && continue
  COUNT=$((COUNT + 1))
  if [[ "$COUNT" -gt 7 ]]; then
    rm -f "$f" "${f}.sha256"
  fi
done <<< "$DAILY_FILES"

# Retain last 4 weekly Sunday backups
WEEKLY_FILES=$(find "$OUTPUT_DIR" -maxdepth 1 -type f \( -name 'weekly_mishtibag_*.dump.age' -o -name 'weekly_mishtibag_*.dump.gpg' \) | sort -r)
WCOUNT=0
while IFS= read -r wf; do
  [[ -z "$wf" ]] && continue
  WCOUNT=$((WCOUNT + 1))
  if [[ "$WCOUNT" -gt 4 ]]; then
    rm -f "$wf" "${wf}.sha256"
  fi
done <<< "$WEEKLY_FILES"

FINAL_SIZE=$(wc -c < "$OUTPUT_DIR/$ENCRYPTED_NAME" | tr -d ' ')
echo "Backup complete: $ENCRYPTED_NAME (${FINAL_SIZE} bytes)"
send_heartbeat "SUCCESS" "$FINAL_SIZE"
