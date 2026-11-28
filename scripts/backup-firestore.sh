#!/usr/bin/env bash
# ==============================================================================
# Account CRM — Free-Only Firestore REST API JSON Snapshot Backup (Phase 4)
# ==============================================================================
# Uses the verified Phase 0 REST API JSON snapshot method (curl + gcloud auth
# print-access-token). Requires ZERO billing, ZERO Cloud Storage buckets, and
# ZERO Cloud Scheduler / KMS / Secret Manager APIs (works on Starter Tier).
#
# Usage:
#   ./scripts/backup-firestore.sh                     # Run live backup to ~/firestore-backup-YYYY-MM-DD
#   ./scripts/backup-firestore.sh --dry-run           # Print plan without calling Firestore
#   ./scripts/backup-firestore.sh --validate-dir DIR  # Validate an existing backup directory & write MANIFEST.txt
#
# Optional environment overrides:
#   PROJECT_ID="sunlit-destiny-mds98"
#   DATABASE_ID="ai-studio-accountcrm-24c5924c-d8aa-4e1e-8cdb-b688bd2c6e9e"
#   BACKUP_DIR="$HOME/firestore-backup-YYYY-MM-DD"
# ==============================================================================

set -euo pipefail

PROJECT_ID="${PROJECT_ID:-sunlit-destiny-mds98}"
DATABASE_ID="${DATABASE_ID:-ai-studio-accountcrm-24c5924c-d8aa-4e1e-8cdb-b688bd2c6e9e}"
TODAY="$(date +%Y-%m-%d)"
BACKUP_DIR="${BACKUP_DIR:-$HOME/firestore-backup-${TODAY}}"

DRY_RUN=false
VALIDATE_DIR=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run)
      DRY_RUN=true
      shift
      ;;
    --validate-dir)
      if [[ $# -lt 2 ]]; then
        echo "ERROR: --validate-dir requires a directory path" >&2
        exit 1
      fi
      VALIDATE_DIR="$2"
      shift 2
      ;;
    -h|--help)
      sed -n '2,20p' "$0"
      exit 0
      ;;
    *)
      echo "ERROR: Unknown argument: $1" >&2
      exit 1
      ;;
  esac
done

TOP_COLLECTIONS=(
  "clients"
  "users"
  "notifications"
  "presence"
  "auditLogs"
  "portals"
)

SUBCOLLECTIONS=(
  "tasks"
  "activities"
)

BASE_URL="https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents"

# ------------------------------------------------------------------------------
# Helper: validate JSON files in a directory, count documents, and write MANIFEST.txt
# ------------------------------------------------------------------------------
validate_and_write_manifest() {
  local target_dir="$1"
  local manifest_path="${target_dir}/MANIFEST.txt"

  if [[ ! -d "$target_dir" ]]; then
    echo "ERROR: Backup directory does not exist: ${target_dir}" >&2
    exit 1
  fi

  if command -v node >/dev/null 2>&1; then
    node - "$target_dir" "$PROJECT_ID" "$DATABASE_ID" "$manifest_path" <<'NODE_SCRIPT'
const fs = require('fs');
const path = require('path');

const [dir, projectId, databaseId, manifestPath] = process.argv.slice(2);
const expectedFiles = [
  'clients.json',
  'users.json',
  'notifications.json',
  'presence.json',
  'auditLogs.json',
  'portals.json',
  'clients_tasks.json',
  'clients_activities.json',
];

const files = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .sort();

if (files.length === 0) {
  console.error('ERROR: No .json files found in', dir);
  process.exit(1);
}

let totalDocs = 0;
const lines = [
  'Account CRM — Firestore REST API JSON Snapshot Manifest',
  '=======================================================',
  `Date (UTC):   ${new Date().toISOString()}`,
  `Project ID:   ${projectId}`,
  `Database ID:  ${databaseId}`,
  `Directory:    ${dir}`,
  `Files Found:  ${files.length}`,
  '',
  'File Counts:',
];

for (const file of files) {
  const fullPath = path.join(dir, file);
  let parsed;
  try {
    const raw = fs.readFileSync(fullPath, 'utf8');
    parsed = JSON.parse(raw);
  } catch (err) {
    console.error(`ERROR: Failed to parse JSON in ${file}: ${err.message}`);
    process.exit(1);
  }

  let count = 0;
  if (parsed && Array.isArray(parsed.documents)) {
    count = parsed.documents.length;
  } else if (Array.isArray(parsed)) {
    count = parsed.length;
  } else if (parsed && typeof parsed === 'object' && Object.keys(parsed).length === 0) {
    count = 0;
  } else {
    console.error(`ERROR: Unexpected JSON structure in ${file} (expected { documents: [...] } or {})`);
    process.exit(1);
  }

  totalDocs += count;
  const bytes = fs.statSync(fullPath).size;
  lines.push(`  - ${file.padEnd(28)} ${String(count).padStart(6)} docs (${bytes} bytes)`);
}

const missing = expectedFiles.filter((f) => !files.includes(f));
lines.push('');
lines.push(`Total Documents: ${totalDocs}`);
if (missing.length > 0) {
  lines.push(`Missing Expected Files: ${missing.join(', ')}`);
} else {
  lines.push('All 8 standard Phase 0 snapshot files verified OK.');
}

fs.writeFileSync(manifest_path_safe(manifestPath), lines.join('\n') + '\n', 'utf8');
console.log(lines.join('\n'));

function manifest_path_safe(p) {
  return p;
}
NODE_SCRIPT
  elif command -v python3 >/dev/null 2>&1; then
    python3 - "$target_dir" "$PROJECT_ID" "$DATABASE_ID" "$manifest_path" <<'PY_SCRIPT'
import json, os, sys
from datetime import datetime, timezone

dir_path, project_id, database_id, manifest_path = sys.argv[1:5]
files = sorted(f for f in os.listdir(dir_path) if f.endswith('.json'))
if not files:
    print(f"ERROR: No .json files found in {dir_path}", file=sys.stderr)
    sys.exit(1)

total_docs = 0
lines = [
    "Account CRM — Firestore REST API JSON Snapshot Manifest",
    "=======================================================",
    f"Date (UTC):   {datetime.now(timezone.utc).isoformat()}",
    f"Project ID:   {project_id}",
    f"Database ID:  {database_id}",
    f"Directory:    {dir_path}",
    f"Files Found:  {len(files)}",
    "",
    "File Counts:",
]

for fname in files:
    fpath = os.path.join(dir_path, fname)
    with open(fpath, "r", encoding="utf-8") as fh:
        parsed = json.load(fh)
    if isinstance(parsed, dict) and isinstance(parsed.get("documents"), list):
        count = len(parsed["documents"])
    elif isinstance(parsed, list):
        count = len(parsed)
    elif parsed == {}:
        count = 0
    else:
        print(f"ERROR: Unexpected JSON shape in {fname}", file=sys.stderr)
        sys.exit(1)
    total_docs += count
    lines.append(f"  - {fname:<28} {count:>6} docs ({os.path.getsize(fpath)} bytes)")

lines.append("")
lines.append(f"Total Documents: {total_docs}")

text = "\n".join(lines) + "\n"
with open(manifest_path, "w", encoding="utf-8") as out:
    out.write(text)
print(text, end="")
PY_SCRIPT
  else
    echo "ERROR: Either node or python3 is required to validate JSON snapshots." >&2
    exit 1
  fi
}

# ------------------------------------------------------------------------------
# Mode 1: Validate an existing backup directory locally
# ------------------------------------------------------------------------------
if [[ -n "$VALIDATE_DIR" ]]; then
  echo "Validating snapshot directory: ${VALIDATE_DIR}"
  validate_and_write_manifest "$VALIDATE_DIR"
  exit 0
fi

# ------------------------------------------------------------------------------
# Mode 2: Dry-run (print exact endpoints and output files without calling API)
# ------------------------------------------------------------------------------
if [[ "$DRY_RUN" == "true" ]]; then
  echo "[DRY-RUN] Firestore REST API JSON Snapshot Plan"
  echo "  Project ID:   ${PROJECT_ID}"
  echo "  Database ID:  ${DATABASE_ID}"
  echo "  Output Dir:   ${BACKUP_DIR}"
  echo "  Base URL:     ${BASE_URL}"
  echo "  Files to export (8 total):"
  for col in "${TOP_COLLECTIONS[@]}"; do
    echo "    - ${BACKUP_DIR}/${col}.json"
  done
  for sub in "${SUBCOLLECTIONS[@]}"; do
    echo "    - ${BACKUP_DIR}/clients_${sub}.json"
  done
  echo "    - ${BACKUP_DIR}/MANIFEST.txt"
  echo "[DRY-RUN] No network requests were sent and no files were written."
  exit 0
fi

# ------------------------------------------------------------------------------
# Mode 3: Live Backup via Firestore REST API (Starter Tier compatible, $0 cost)
# ------------------------------------------------------------------------------
for cmd in curl gcloud; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "ERROR: Required command not found: ${cmd}" >&2
    exit 1
  fi
done

if ! command -v node >/dev/null 2>&1 && ! command -v python3 >/dev/null 2>&1; then
  echo "ERROR: Either node or python3 is required for pagination merging and JSON validation." >&2
  exit 1
fi

echo "Obtaining Google Cloud access token via gcloud..."
ACCESS_TOKEN="$(gcloud auth print-access-token)"
if [[ -z "$ACCESS_TOKEN" ]]; then
  echo "ERROR: Failed to obtain access token. Run 'gcloud auth login' first." >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

# Fetch all pages of a Firestore REST collection endpoint and merge into `{ "documents": [...] }`
fetch_collection_paginated() {
  local endpoint_url="$1"
  local output_file="$2"
  local tmp_dir
  tmp_dir="$(mktemp -d)"
  local page_num=0
  local page_token=""

  while true; do
    page_num=$((page_num + 1))
    local url="${endpoint_url}?pageSize=300"
    if [[ -n "$page_token" ]]; then
      url="${url}&pageToken=${page_token}"
    fi

    local page_file="${tmp_dir}/page_${page_num}.json"
    local http_code
    http_code="$(curl -sS -w "%{http_code}" -o "$page_file" \
      -H "Authorization: Bearer ${ACCESS_TOKEN}" \
      -H "Accept: application/json" \
      "$url")"

    if [[ "$http_code" -lt 200 || "$http_code" -ge 300 ]]; then
      echo "ERROR: HTTP ${http_code} fetching ${url}" >&2
      cat "$page_file" >&2
      rm -rf "$tmp_dir"
      exit 1
    fi

    page_token="$(node -e '
      const fs = require("fs");
      const data = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      process.stdout.write(data.nextPageToken || "");
    ' "$page_file" 2>/dev/null || python3 -c '
import json, sys
data = json.load(open(sys.argv[1], encoding="utf-8"))
sys.stdout.write(data.get("nextPageToken", ""))
' "$page_file")"

    if [[ -z "$page_token" ]]; then
      break
    fi
  done

  # Merge all pages into one clean REST JSON file `{ "documents": [...] }`
  node - "$tmp_dir" "$output_file" <<'MERGE_JS'
const fs = require('fs');
const path = require('path');
const [tmpDir, outFile] = process.argv.slice(2);
const pages = fs.readdirSync(tmpDir).filter((f) => f.endsWith('.json')).sort();
const allDocs = [];
for (const p of pages) {
  const parsed = JSON.parse(fs.readFileSync(path.join(tmpDir, p), 'utf8'));
  if (Array.isArray(parsed.documents)) {
    allDocs.push(...parsed.documents);
  }
}
fs.writeFileSync(outFile, JSON.stringify({ documents: allDocs }, null, 2) + '\n', 'utf8');
MERGE_JS

  rm -rf "$tmp_dir"
}

echo "Starting Firestore REST JSON backup into ${BACKUP_DIR}..."

# 1. Export top-level collections
for col in "${TOP_COLLECTIONS[@]}"; do
  echo "  -> Exporting ${col}..."
  fetch_collection_paginated "${BASE_URL}/${col}" "${BACKUP_DIR}/${col}.json"
done

# 2. Extract all client IDs from clients.json to export per-client subcollections
CLIENT_IDS="$(node -e '
  const fs = require("fs");
  const data = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  for (const doc of data.documents || []) {
    const parts = String(doc.name || "").split("/");
    const id = parts[parts.length - 1];
    if (id) console.log(id);
  }
' "${BACKUP_DIR}/clients.json")"

for sub in "${SUBCOLLECTIONS[@]}"; do
  echo "  -> Exporting clients/*/${sub}..."
  sub_tmp_dir="$(mktemp -d)"
  idx=0
  while IFS= read -r cid; do
    [[ -z "$cid" ]] && continue
    idx=$((idx + 1))
    fetch_collection_paginated "${BASE_URL}/clients/${cid}/${sub}" "${sub_tmp_dir}/client_${idx}.json"
  done <<< "$CLIENT_IDS"

  node - "$sub_tmp_dir" "${BACKUP_DIR}/clients_${sub}.json" <<'MERGE_SUB'
const fs = require('fs');
const path = require('path');
const [tmpDir, outFile] = process.argv.slice(2);
const files = fs.readdirSync(tmpDir).filter((f) => f.endsWith('.json')).sort();
const allDocs = [];
for (const f of files) {
  const parsed = JSON.parse(fs.readFileSync(path.join(tmpDir, f), 'utf8'));
  if (Array.isArray(parsed.documents)) {
    allDocs.push(...parsed.documents);
  }
}
fs.writeFileSync(outFile, JSON.stringify({ documents: allDocs }, null, 2) + '\n', 'utf8');
MERGE_SUB
  rm -rf "$sub_tmp_dir"
done

# 3. Validate every JSON file and generate MANIFEST.txt
echo ""
echo "Validating snapshot files and writing MANIFEST.txt..."
validate_and_write_manifest "$BACKUP_DIR"

echo ""
echo "Backup complete: ${BACKUP_DIR}"
echo "Reminder: Keep the last 4 weekly snapshots and prune older directories after verifying MANIFEST.txt."
