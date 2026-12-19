"""End-to-end pipeline tests: ECU TX -> CAN Bus -> Receiver -> Decoder -> Dashboard state."""

import time

from backend.simulation_engine import AutomotiveSimulationEngine


def test_full_pipeline_populates_all_ecus_and_updates_on_controls():
    eng = AutomotiveSimulationEngine(transport_type="internal", baudrate=500_000, mode="CAN_2_0A")
    try:
        # Step enough virtual ticks for all periodic messages (up to 500ms period)
        for _ in range(35):
            eng.step_once(dt=0.02)
            time.sleep(0.016)

        snap = eng.full_telemetry(frame_limit=100)
        signals = snap["vehicle"]["signals"]
        assert snap["bus"]["total_tx"] > 20
        assert snap["bus"]["total_rx"] > 20
        assert signals["engine_running"] is True
        assert signals["engine_rpm"] >= 700.0
        assert signals["battery_voltage_v"] > 12.0
        assert len(snap["ecus"]) == 6

        # Apply driving controls and verify dashboard state updates strictly via CAN
        eng.apply_controls({
            "parking_brake": False,
            "gear_position": "D",
            "accelerator_pct": 90,
            "left_indicator": True,
        })
        for _ in range(50):
            eng.step_once(dt=0.04)
            time.sleep(0.012)

        updated = eng.state_manager.snapshot()["signals"]
        assert updated["gear_position_label"] == "D"
        assert updated["left_indicator"] is True
        assert updated["vehicle_speed"] > 20.0
        assert updated["engine_rpm"] > 1500.0

        # Stop engine -> RPM drops to 0 via CAN
        eng.apply_controls({"engine_running": False})
        for _ in range(35):
            eng.step_once(dt=0.05)
            time.sleep(0.012)
        stopped = eng.state_manager.snapshot()["signals"]
        assert stopped["engine_running"] is False
        assert stopped["engine_rpm"] == 0.0
    finally:
        eng.stop()


def test_timeout_detection_when_ecu_disabled():
    eng = AutomotiveSimulationEngine()
    try:
        eng.step_once(dt=0.02)
        eng.ecu_network.set_ecu_enabled("TCM", False)
        time.sleep(0.45)  # GearPosition timeout is 400ms
        eng.step_once(dt=0.02)
        state = eng.state_manager.snapshot()
        assert "GearPosition" in state["timeouts"]
        diag = eng.diagnostics.snapshot()
        assert any(d["code"] == "U0101" for d in diag["active_dtcs"])
    finally:
        eng.stop()


def test_csv_export_and_fault_injection():
    eng = AutomotiveSimulationEngine()
    try:
        for _ in range(10):
            eng.step_once(dt=0.02)
            time.sleep(0.01)
        csv_text = eng.logger.export_csv()
        assert "Timestamp,CAN ID,Format,DLC,Data,ECU,Message,Direction" in csv_text
        assert len(csv_text.strip().splitlines()) > 5

        eng.diagnostics.set_fault_flag("engine_overheat", True)
        eng.diagnostics.set_fault_flag("low_battery", True)
        for _ in range(15):
            eng.step_once(dt=0.05)
        diag = eng.diagnostics.snapshot()
        codes = {d["code"] for d in diag["active_dtcs"]}
        assert "P0217" in codes
        assert "P0562" in codes

        eng.diagnostics.clear_all_faults()
        eng.step_once(dt=0.02)
        assert len(eng.diagnostics.snapshot()["cleared_dtcs"]) >= 2
    finally:
        eng.stop()


def test_tx_studio_raw_signal_and_cyclic_override():
    eng = AutomotiveSimulationEngine()
    try:
        eng.step_once(dt=0.02)
        # Send manual speed 165 km/h with ECU override & cyclic job
        rec = eng.send_signal_message(
            "VehicleSpeed",
            {"vehicle_speed": 165.0, "wheel_speed_fl": 165.0, "wheel_speed_fr": 165.0},
            override_ecu=True,
            cyclic=True,
            period_ms=20,
        )
        assert rec["ok"] is True
        assert rec["id_hex"] == "0x100"
        assert "VehicleSpeed" in eng.tx_studio_snapshot()["suppressed_messages"]

        # Step physics several times — override must hold 165 km/h on dashboard
        for _ in range(10):
            eng.step_once(dt=0.02)
            time.sleep(0.025)
        assert abs(eng.state_manager.snapshot()["signals"]["vehicle_speed"] - 165.0) < 0.2

        # Raw custom frame (Hazard ON on 0x106)
        raw_rec = eng.send_raw_frame("0x106", "24 00 00 00 00 00 00 00", override_ecu=True)
        assert raw_rec["ok"] is True
        assert eng.state_manager.snapshot()["signals"]["hazard_lights"] is True

        # Release all overrides -> virtual ECUs take back control
        eng.clear_all_overrides()
        assert eng.tx_studio_snapshot()["suppressed_messages"] == []
        for _ in range(5):
            eng.step_once(dt=0.02)
            time.sleep(0.025)
        assert eng.state_manager.snapshot()["signals"]["vehicle_speed"] < 5.0
    finally:
        eng.stop()
