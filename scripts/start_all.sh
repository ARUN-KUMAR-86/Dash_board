#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}"

# Build frontend dist once if missing so single-port serving works cleanly
if [ ! -d "${ROOT_DIR}/frontend/dist" ]; then
  echo "[APEX-CAN] frontend/dist not found; building production bundle..."
  (cd "${ROOT_DIR}/frontend" && npm run build)
fi

PORT="${PORT:-8000}"
echo "[APEX-CAN] Launching Integrated Instrument Cluster & Virtual CAN Simulator"
echo "  Open in browser: http://localhost:${PORT}"
exec "${ROOT_DIR}/scripts/start_simulator.sh"
