"""Tests for vehicle dynamics: engine start/stop, gear shifts, throttle, brake."""

from backend.vehicle_dynamics import VehicleDynamicsSimulator


def test_engine_start_and_stop():
    sim = VehicleDynamicsSimulator()
    sim.set_engine_running(False)
    for _ in range(40):
        st = sim.step(dt=0.05)
    assert st.engine_running is False
    assert st.engine_rpm == 0.0

    sim.set_engine_running(True)
    for _ in range(30):
        st = sim.step(dt=0.05)
    assert st.engine_running is True
    assert st.engine_rpm >= 700.0


def test_accelerator_and_brake_in_drive():
    sim = VehicleDynamicsSimulator()
    sim.inputs.parking_brake = False
    sim.set_gear(3)  # D
    sim.inputs.accelerator_pct = 85.0
    sim.inputs.brake_pct = 0.0

    for _ in range(100):
        st = sim.step(dt=0.05)
    assert st.speed_kmh > 50.0
    assert st.engine_rpm > 1800.0
    assert st.drive_gear >= 2

    peak_speed = st.speed_kmh
    sim.inputs.accelerator_pct = 0.0
    sim.inputs.brake_pct = 90.0
    for _ in range(60):
        st = sim.step(dt=0.05)
    assert st.speed_kmh < peak_speed * 0.4


def test_gear_changes_prnd():
    sim = VehicleDynamicsSimulator()
    assert sim.inputs.gear_position == 0  # P
    sim.set_gear(2)
    assert sim.inputs.gear_position == 2  # N
    sim.set_gear(1)
    assert sim.inputs.gear_position == 1  # R
    sim.set_gear(3)
    assert sim.inputs.gear_position == 3  # D
    # Shifting into P while moving fast must be blocked
    sim.state.speed_kmh = 80.0
    sim.set_gear(0)
    assert sim.inputs.gear_position == 3
