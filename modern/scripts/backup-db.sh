#!/usr/bin/env bash
set -euo pipefail

DB_FILE="/home/liam/game/OGameX/modern/data/ogamex.db"
BACKUP_DIR="/home/liam/game/OGameX/modern/backups"
mkdir -p "$BACKUP_DIR"

if [ ! -f "$DB_FILE" ]; then
  echo "Database not found at $DB_FILE"
  exit 1
fi

STAMP=$(date +"%Y-%m-%d_%H%M%S")
OUT="$BACKUP_DIR/ogamex-$STAMP.db"

# Safe online SQLite backup using Python's built-in sqlite3 backup API
python3 - "$DB_FILE" "$OUT" <<'PY'
import sqlite3, sys
src = sqlite3.connect(sys.argv[1])
dst = sqlite3.connect(sys.argv[2])
with dst:
    src.backup(dst)
dst.close()
src.close()
PY

gzip -f "$OUT"
# Keep only the 7 most recent backups
ls -1t "$BACKUP_DIR"/ogamex-*.db.gz 2>/dev/null | tail -n +8 | xargs -r rm -f
echo "Backup created: ${OUT}.gz"
