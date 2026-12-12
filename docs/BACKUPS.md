# Mishtibag Database Backups & Restore Guide

Mishtibag uses **Neon PostgreSQL (PostgreSQL 18)** with Prisma ORM. Because production traffic uses a **pooled** connection (`-pooler` hostname), `pg_dump` and `pg_restore` **must** always connect to the **unpooled** host (the same hostname with `-pooler.` removed) to avoid prepared-statement and transaction-pooling errors.

## 1. Encryption & Security Rules
- Customer backups contain PII (names, phone numbers, delivery addresses).
- **All backups must be encrypted** before hitting persistent storage or leaving the CI runner.
- `scripts/backup/backup-db.sh` uses:
  1. **`age` asymmetric encryption** (`age -r $BACKUP_AGE_PUBLIC_KEY`) when `age` and `BACKUP_AGE_PUBLIC_KEY` are available (recommended — the CI workflow installs `age` and only needs the public key, keeping the private key offline).
  2. **Automatic GPG AES-256 fallback** (`gpg --symmetric --cipher-algo AES256`) using `BACKUP_PASSPHRASE` when `age` is not installed locally.
- Every encrypted artifact includes a `.sha256` checksum sidecar file.
- Temporary unencrypted dumps live inside a `chmod 700` `mktemp -d` folder and are destroyed automatically on exit via `trap`.

## 2. Installing Prerequisites (Ubuntu / Debian)
```bash
sudo apt-get update
sudo apt-get install -y curl ca-certificates gnupg age
sudo install -d /usr/share/postgresql-common/pgdg
sudo curl -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc --fail https://www.postgresql.org/media/keys/ACCC4CF8.asc
. /etc/os-release
echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt ${VERSION_CODENAME}-pgdg main" | sudo tee /etc/apt/sources.list.d/pgdg.list > /dev/null
sudo apt-get update
sudo apt-get install -y postgresql-client-18
```

## 3. Generating an `age` Key Pair (Recommended)
Run once on your trusted local machine (never inside the git repo):
```bash
mkdir -p ~/.config/mishtibag-backup && chmod 700 ~/.config/mishtibag-backup
age-keygen -o ~/.config/mishtibag-backup/age-identity.txt
chmod 600 ~/.config/mishtibag-backup/age-identity.txt
```
- The output prints `# public key: age1...`. Save that **public key** into GitHub Actions Secret `BACKUP_AGE_PUBLIC_KEY`.
- Keep `~/.config/mishtibag-backup/age-identity.txt` **offline / password-manager safe** — never commit or upload it anywhere.

## 4. Automated Nightly GitHub Actions Backup
Workflow: `.github/workflows/db-backup.yml` (runs nightly at `18:30 UTC` / `00:30 Asia/Dhaka`).

Required **private repository** GitHub Actions Secrets:
- `DATABASE_URL` — Neon Postgres connection string (pooled or unpooled; the script strips `-pooler.` automatically).
- `BACKUP_AGE_PUBLIC_KEY` — Public `age1...` recipient key.
- `BACKUP_HEARTBEAT_URL` — e.g. `https://mishtibag-server.vercel.app/api/v1/webhooks/backup-heartbeat`
- `BACKUP_HEARTBEAT_TOKEN` — Matching server `BACKUP_HEARTBEAT_TOKEN` env variable.

> **Important:** The workflow enforces `github.event.repository.private == true` and aborts before running if the repo is public.

## 5. Manual Backup, Verification & Local Restore Drills
### Run a manual encrypted backup locally:
```bash
export DATABASE_URL="postgresql://..."
export BACKUP_AGE_PUBLIC_KEY="age1..." # or export BACKUP_PASSPHRASE="..."
./scripts/backup/backup-db.sh --source manual --output-dir ./backups
```
Retention keeps the **last 7 daily** files plus **last 4 weekly (Sunday)** backups locally.

### Verify a backup archive without modifying production:
```bash
export BACKUP_AGE_PRIVATE_KEY_FILE="$HOME/.config/mishtibag-backup/age-identity.txt"
./scripts/backup/verify-backup.sh ./backups/mishtibag_YYYY-MM-DD_HHMMSS.dump.age
```
To also test a full restore into a **local scratch database**:
```bash
./scripts/backup/verify-backup.sh ./backups/mishtibag_YYYY-MM-DD_HHMMSS.dump.age "postgresql://postgres:postgres@localhost:5432/mishtibag_scratch"
```

### Restore a backup to a local or recovery database:
```bash
./scripts/backup/restore-db.sh ./backups/mishtibag_YYYY-MM-DD_HHMMSS.dump.age "postgresql://postgres:postgres@localhost:5432/mishtibag_restore"
```
> By design, `restore-db.sh` refuses to overwrite any URL containing `neon.tech` unless double-confirmed with `ALLOW_PRODUCTION_RESTORE=YES_I_REALLY_MEAN_IT` and `--allow-production-confirm-i-know-what-im-doing`.

## 6. Neon Instant Restore (Point-in-Time Recovery)
Neon also provides branch-based Point-in-Time Restore (PITR) from the Neon Console (retention depends on your Neon plan: ~6 hours on Free, up to 7 days on Launch, 30 days on Scale). Use encrypted `pg_dump` artifacts as your **independent** off-Neon copy alongside Neon PITR.
