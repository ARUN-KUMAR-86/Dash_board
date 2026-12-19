#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}"

if [ -d "${ROOT_DIR}/.venv" ]; then
  source "${ROOT_DIR}/.venv/bin/activate"
fi

HOST="${HOST:-0.0.0.0}"
PORT="${PORT:-8000}"
export CAN_TRANSPORT="${CAN_TRANSPORT:-internal}"
export CAN_CHANNEL="${CAN_CHANNEL:-vcan0}"
export CAN_BAUDRATE="${CAN_BAUDRATE:-500000}"
export CAN_MODE="${CAN_MODE:-CAN_2_0A}"

echo "[APEX-CAN] Starting CAN Simulator & Backend API on http://${HOST}:${PORT}"
echo "  Transport: ${CAN_TRANSPORT} | Channel: ${CAN_CHANNEL} | Mode: ${CAN_MODE} | Baud: ${CAN_BAUDRATE}"
exec uvicorn backend.main:app --host "${HOST}" --port "${PORT}"
