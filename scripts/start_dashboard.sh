#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}/frontend"

echo "[APEX-CAN] Starting Digital Instrument Cluster UI on http://localhost:5173"
exec npm run dev -- --host 0.0.0.0 --port 5173
