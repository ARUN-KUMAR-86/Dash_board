#!/usr/bin/env bash
set -euo pipefail

IFACE="${1:-vcan0}"

if ! command -v ip >/dev/null 2>&1; then
  echo "Error: 'ip' command not found. Install iproute2."
  exit 1
fi

echo "[APEX-CAN] Loading Linux vcan kernel module..."
sudo modprobe vcan

if ip link show "${IFACE}" >/dev/null 2>&1; then
  echo "[APEX-CAN] Interface ${IFACE} already exists. Bringing it UP..."
  sudo ip link set up "${IFACE}"
else
  echo "[APEX-CAN] Creating virtual CAN interface ${IFACE}..."
  sudo ip link add dev "${IFACE}" type vcan
  sudo ip link set up "${IFACE}"
fi

# Enable CAN FD MTU (72 bytes) if supported
sudo ip link set dev "${IFACE}" mtu 72 2>/dev/null || true

ip -details link show "${IFACE}"
echo "[APEX-CAN] ${IFACE} is ready! Launch with: CAN_TRANSPORT=socketcan CAN_CHANNEL=${IFACE} ./scripts/start_simulator.sh"
