#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
echo "[APEX-CAN] Installing dependencies in ${ROOT_DIR} (Ubuntu 24)..."

# Optional system packages for SocketCAN tools
if command -v apt-get >/dev/null 2>&1; then
  echo "[APEX-CAN] Note: For optional SocketCAN CLI tools run: sudo apt-get install -y can-utils iproute2 linux-modules-extra-\$(uname -r)"
fi

# Backend Python dependencies (inside .venv if not already present)
if [ ! -d "${ROOT_DIR}/.venv" ]; then
  echo "[APEX-CAN] Creating Python virtual environment (.venv)..."
  python3 -m venv "${ROOT_DIR}/.venv"
fi
source "${ROOT_DIR}/.venv/bin/activate"
pip install --upgrade pip
pip install -r "${ROOT_DIR}/backend/requirements.txt"

# Frontend Node.js dependencies
echo "[APEX-CAN] Installing frontend packages..."
cd "${ROOT_DIR}/frontend"
npm install

echo "[APEX-CAN] Building frontend production bundle..."
npm run build

echo "[APEX-CAN] Installation complete!"
echo "  Start full app:  ./scripts/start_all.sh"
echo "  Setup vcan0:     sudo ./scripts/setup_vcan.sh"
