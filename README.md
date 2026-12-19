# APEX-CAN: Advanced Automotive Digital Instrument Cluster & Virtual CAN Bus Simulator

A full-stack, real-time automotive digital instrument cluster and virtual multi-ECU CAN bus simulation environment built for **Ubuntu 24**.

Works completely out-of-the-box with zero physical CAN hardware via an **Internal Software CAN Bus**, and optionally integrates with Linux **SocketCAN (`vcan0`)**.

![APEX-CAN Auto Mode Demo](media/apex_can_demo.gif)

> Full HD recording (`1280×720`, 30 fps): [media/apex_can_demo.mp4](media/apex_can_demo.mp4)

---

## 1. System Architecture

```text
Interactive Controls (UI / REST)
        │
        ▼
VehicleDynamicsSimulator (physics, RPM, gears, drag, brake, fuel, temps, battery, odo)
        │
        ▼
VirtualECUNetwork (6 ECUs: ECM, TCM, BCM, ICM, BMS, ABS)
        │
        ▼
CANFrameEncoder (Intel little-endian bit packing, scaling, offset, CAN 2.0A / 2.0B / CAN FD)
        │
        ▼
CANTransport (InternalSoftwareCANBus OR SocketCAN vcan0)
        │
        ▼
CANReceiver (frame decode, frequency Hz, bus load %, error counts, timeout detection)
        │
        ▼
VehicleStateManager (STRICTLY populated from decoded CAN frames — never hardcoded!)
        │
        ▼
FastAPI WebSocket (/ws/telemetry @ 20 Hz) ──► React + TypeScript Digital Instrument Cluster
```

### Project Layout

```text
dashboard/
├── backend/
│   ├── can_frame.py            # CANFrame dataclass, 11/29-bit & DLC validation, bit-time load calc
│   ├── can_database.py         # DBC-style message & signal catalog (12 messages, 6 ECUs)
│   ├── can_codec.py            # Bit-level Intel encoder/decoder, scaling, offset, enums
│   ├── can_transport.py        # Internal software CAN bus + Linux SocketCAN (vcan0)
│   ├── vehicle_dynamics.py     # Physics engine (throttle, brake, auto 6-spd, fuel, coolant, BMS)
│   ├── virtual_ecus.py         # ECM, TCM, BCM, ICM, BMS, ABS periodic transmitters
│   ├── can_receiver.py         # RX decoder, rolling bus-load %, frequency & timeout tracking
│   ├── vehicle_state.py        # Decoded-only vehicle state store + per-message freshness
│   ├── diagnostics.py          # Fault injection flags + active/cleared DTC engine
│   ├── can_logger.py           # Ring buffer logger, filtering, search, CSV export
│   ├── simulation_engine.py    # 50 Hz orchestrator loop
│   └── main.py                 # FastAPI REST + WebSocket server + SPA static host
├── frontend/                   # React 18 + TypeScript + Vite dark automotive HMI
│   └── src/
│       ├── components/         # ClusterTopBar, SpeedometerGauge, TachometerGauge,
│       │                       # TellTaleStrip, StartupOverlay, CenterMapView, PedalControl
│       ├── components/screens/ # MainDashboard, CanTransmitter, CanBusMonitor, VirtualEcuMonitor,
│       │                       # VehicleControlPanel, CanMessageLogger, VehicleDiagnostics
│       ├── hooks/              # useCanStream, useStartupSequence, useAutoDriveTest, useCenterMapInterrupt
│       └── types/              # telemetry.ts, theme.ts, map.ts
├── tests/                      # 17 automated pytest checks
├── config/can_database.json    # Exported JSON CAN message database spec
└── scripts/                    # install.sh, setup_vcan.sh, start_all.sh, start_simulator.sh, start_dashboard.sh
```

---

## 2. Virtual ECU Network & CAN Message Database

All signals use **Intel little-endian** bit ordering. Every message supports both **CAN 2.0A (11-bit standard)** and **CAN 2.0B (29-bit extended)** identifiers, plus **CAN FD (12-byte payload with sequence + XOR checksum bytes)**.

| Std ID | Ext ID (29-bit) | Message | ECU | DLC | Period | Key Signals & Scaling |
|---|---|---|---|---|---|---|
| `0x100` | `0x18FEF100` | VehicleSpeed | ABS | 8 | 20 ms | `vehicle_speed` (×0.01 km/h), `wheel_speed_fl/fr`, `abs_active`, `traction_control` |
| `0x101` | `0x0CF00400` | EngineRPM | ECM | 8 | 20 ms | `engine_rpm` (×0.25 rpm), `throttle_pos` (×0.5%), `engine_load`, `torque_nm` |
| `0x102` | `0x18FE0100` | EngineStatus | ECM | 8 | 100 ms | `engine_running`, `ignition_state`, `mil_warning`, `overheat_warning`, `fuel_rate_lph` |
| `0x103` | `0x18FEFC00` | FuelLevel | ECM | 8 | 200 ms | `fuel_level_pct` (×0.01%), `avg_consumption_l100km`, `range_km`, `low_fuel_warning` |
| `0x104` | `0x18FEEE00` | CoolantTemp | ECM | 8 | 200 ms | `coolant_temp_c` (-40 offset), `oil_temp_c`, `outside_temp_c`, `coolant_warning` |
| `0x105` | `0x18F00503` | GearPosition | TCM | 8 | 50 ms | `gear_position` (P/R/N/D), `drive_gear` (1–6), `trans_status`, `trans_temp_c` |
| `0x106` | `0x18FE4121` | Indicators | BCM | 8 | 50 ms | `left_indicator`, `right_indicator`, `hazard_lights`, `headlight_on`, `high_beam`, `blinker_phase` |
| `0x107` | `0x18FEF20B` | BrakeStatus | ABS | 8 | 50 ms | `brake_pedal_pct`, `brake_active`, `parking_brake`, `steering_angle_deg` (signed ×0.1°) |
| `0x108` | `0x18FEF7F4` | BatteryVoltage | BMS | 8 | 200 ms | `battery_voltage_v` (×0.001 V), `battery_soc_pct`, `charging_active`, `battery_current_a` |
| `0x109` | `0x18FE4E21` | DoorStatus | BCM | 8 | 100 ms | `door_fl/fr/rl/rr`, `trunk_open`, `seatbelt_fastened`, `any_door_open`, `seatbelt_warning` |
| `0x10A` | `0x18FEC117` | OdometerTrip | ICM | 8 | 250 ms | `odometer_km` (uint32 ×0.1 km), `trip_a_km`, `trip_b_km` |
| `0x10B` | `0x18FEFF17` | VehicleHealth | ICM | 8 | 500 ms | `health_score`, `active_dtc_count`, `speed_warning`, `cluster_mode`, `ecu_heartbeat` |

---

## 3. Seven Integrated HMI Screens

1. **Main Cluster Dashboard** — Clean hypercar oval instrument cluster with circular Speedometer (0–240 km/h) and Tachometer (0–8000 RPM), smooth needles, dynamic green→yellow→red side wings, redline warning, ISO tell-tale warning strip, top-down vehicle door/light wireframe, PRND + automatic gear indicator (`D1–D6`), Fuel & Coolant gauges, Odometer/Trip A/B, Battery Voltage, Vehicle Health, CAN timeout banners, drive modes (`Comfort / Sport / Eco`), **Key-On Startup Animation**, optional **Google Maps center view**, and top bar quick controls (Map Pin, Key ignition replay, Fullscreen).
2. **CAN TX Studio & Auto Mode** — Signal-level & raw hex frame transmitter (`0x100`–`0x10B`, 11-bit/29-bit/CAN FD, one-shot & cyclic jobs with ECU override) plus the **18-phase Auto Mode full-car test runner** (`0.25x / 0.5x / 1x / 2x` speed, Loop, Pause/Resume, Stop & Reset, live checklist, and floating HUD pill on other tabs).
3. **CAN Bus Monitor** — Live streaming table (`Timestamp | CAN ID | DLC | Data | ECU | Freq | Decoded Signal | Direction`) with pause/resume, filter by CAN ID / ECU / Direction, search, CSV export, clear, bus load %, frame rate, and error counters.
4. **Virtual ECU Monitor** — All 6 ECUs (`ECM`, `TCM`, `BCM`, `ICM`, `BMS`, `ABS`) with real-time TX counts, error counts, per-message freshness age, and one-click ECU power-loss toggles.
5. **Vehicle Control Panel** — Interactive driving controls: Start/Stop Engine button, Ignition switch (`OFF/ACC/ON/CRANK`), PRND selector, Accelerator & Brake pedals, SVG Steering Wheel, Indicators, Hazards, Headlights, High Beam, Parking Brake, Seatbelt, 5 Door/Trunk switches, Speed limit threshold, Ambient temperature, Trip resets, Refuel, **Dashboard Color Theme picker**, and **Google Map in Cluster Center** settings (ON/OFF, city/address/`lat,lng`, presets, GPS).
6. **CAN Message Logger & Protocol Config** — Live switch between `CAN 2.0A`, `CAN 2.0B`, and `CAN FD`, baud rates (`125 / 250 / 500 / 1000 kbps`), transport (`Internal` or `SocketCAN vcan0`), CSV log export, and full CAN database specification viewer.
7. **Vehicle Diagnostics & Fault Injection** — Inject CAN bus disconnect, ECU communication loss, message timeout (`0x100`), invalid signal corruption, low battery, engine overheating, low fuel, and sensor malfunction; inspect active and cleared DTC history.

### Highlights

- **Key-On Ignition Startup Animation (~3.4s)** — 5-stage sequence (wake horizon laser + shockwave, 60fps dual needle sweep `0 → max`, OEM sequential tell-tale bulb check & ECU verification, peak redline flash + unlock turn-signal confirmation, smooth settle onto live CAN values, and `SYSTEM READY` sheen). Triggers on initial load, when Ignition moves from `OFF → ACC/ON/CRANK`, when the engine starts, or via the top bar **Key** icon. Ignition `OFF` enters a dimmed standby screen.
- **Dashboard Color Themes (`Controls`)** — Persisted in `localStorage`:
  - **Primary** *(default)* — Original electric cyan cockpit.
  - **Black & Grey** — Matte charcoal black & brushed titanium grey.
  - **Carbon & Crimson** — Deep carbon black & racing red.
  - **Obsidian & Gold** — Night black & champagne gold.
- **Google Maps in Cluster Center (`Controls` & Top Bar Map Pin)** — When enabled, displays a dark night-mode Google Maps embed inside the center pod with a floating gear/location pill and steering-linked arrow (requires internet access for tiles). Any change to `P/R/N/D`, indicators, hazards, lights, doors, trunk, seatbelt, parking brake, engine/ignition, drive mode, or warnings immediately reveals the original vehicle screen with a **`MAP IN 3S`** countdown and returns smoothly to the map 3 seconds after the last change.
- **Auto Mode Full-Car Test (`CAN TX`)** — Runs **18 phases** (`91.5s` at `1x`) at **`0.25x`**, **`0.5x`**, **`1x`**, or **`2x`** speed with optional looping:
  1. Key-Off Standby (`0x102`)
  2. Key-On & Startup (`0x100–0x10B`)
  3. Doors & Seatbelt (`0x109`, sequential + all-open wireframe)
  4. Lights & Blinkers (`0x106`, low/high beam, turns, hazards)
  5. Google Map & 3s Return (`NAV · 0x106`)
  6. Color Themes (`Primary`, `Black & Grey`, `Carbon & Crimson`, `Obsidian & Gold`)
  7. Temp & Speed Limit (`0x104 · 0x10B`, `-5°C → 42°C`, `60 → 120 km/h`)
  8. Reverse & Neutral (`0x105 · 0x107`)
  9. City Drive — Comfort (`0x100 · 0x101 · 0x105`)
  10. Highway Pull — Sport (`0x100 · 0x101 · 0x10B`)
  11. Hard Brake & ABS (`0x100 · 0x107`, live CAN TX ABS/TCS flags)
  12. Eco & Charging (`0x103 · 0x108`)
  13. Warning Tell-Tales (`0x102–0x104 · 0x108`, MIL, overheat, low fuel, low battery DTCs)
  14. CAN Msg Timeout (`0x100`)
  15. ECU Comm Loss (`ABS · ECM`)
  16. Invalid Signal Fault (`RX Error`)
  17. CAN 2.0B / FD Mode (`29-bit · FD`, sends extended `0x18FEF100`)
  18. Clear & Park (`0x105 · 0x107 · 0x10B`, restores previous theme & map state, refuels 100%, resets trips)

---

## 4. Installation & Execution (Ubuntu 24)

### Option A: Automated Install & Single-Command Launch

```bash
chmod +x scripts/*.sh
./scripts/install.sh
./scripts/start_all.sh
```

Open **http://localhost:8000** in your browser.

### Option B: Separate Dev Servers (Hot Reload)

Terminal 1 (CAN Simulator & FastAPI Backend):
```bash
./scripts/start_simulator.sh
```

Terminal 2 (React Vite Frontend):
```bash
./scripts/start_dashboard.sh
```

Open **http://localhost:5173** in your browser.

### Option C: Using Linux SocketCAN (`vcan0`)

```bash
sudo ./scripts/setup_vcan.sh vcan0
CAN_TRANSPORT=socketcan CAN_CHANNEL=vcan0 ./scripts/start_all.sh
```

You can inspect live frames directly from Ubuntu using `can-utils`:
```bash
candump vcan0
```

---

## 5. Running Automated Tests

```bash
python3 -m pytest -v tests/
```

Covers signal encoding/decoding, scaling & clamping, signed & offset signals, 11-bit/29-bit CAN ID validation, Classical & CAN FD DLC validation, internal bus TX/RX & disconnect, engine start/stop, gear shifts, throttle & brake physics, timeout detection, fault injection, DTC tracking, and CSV export.
