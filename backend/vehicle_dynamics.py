"""Physics-based vehicle dynamics simulator driven by interactive controls."""

from __future__ import annotations

from dataclasses import dataclass, field
import math
import time
from typing import Dict


# Gear ratios for 6-speed automatic in Drive (D)
GEAR_RATIOS = {1: 3.85, 2: 2.24, 3: 1.52, 4: 1.15, 5: 0.88, 6: 0.72}
UPSHIFT_RPM = 4600.0
DOWNSHIFT_RPM = 1850.0


@dataclass
class DriverInputs:
    accelerator_pct: float = 0.0        # 0..100
    brake_pct: float = 0.0              # 0..100
    steering_angle_deg: float = 0.0     # -540..540
    gear_position: int = 0              # 0=P, 1=R, 2=N, 3=D
    ignition_state: int = 2             # 0=OFF, 1=ACC, 2=ON, 3=CRANK
    engine_requested: bool = True
    left_indicator: bool = False
    right_indicator: bool = False
    hazard_lights: bool = False
    headlight_on: bool = True
    high_beam: bool = False
    parking_brake: bool = True
    seatbelt_fastened: bool = True
    sport_mode: bool = False
    door_fl: bool = False
    door_fr: bool = False
    door_rl: bool = False
    door_rr: bool = False
    trunk_open: bool = False
    cluster_mode: int = 0               # 0=COMFORT, 1=SPORT, 2=ECO


@dataclass
class VehiclePhysicsState:
    speed_kmh: float = 0.0
    wheel_speed_fl: float = 0.0
    wheel_speed_fr: float = 0.0
    abs_active: bool = False
    traction_control: bool = False

    engine_rpm: float = 820.0
    engine_running: bool = True
    ignition_state: int = 2
    engine_load_pct: float = 12.0
    torque_nm: float = 28.0
    fuel_rate_lph: float = 0.85
    oil_pressure_kpa: float = 240.0

    fuel_level_pct: float = 72.5
    avg_consumption_l100km: float = 7.4
    range_km: float = 540.0

    coolant_temp_c: float = 88.0
    oil_temp_c: float = 92.0
    outside_temp_c: float = 24.0
    trans_temp_c: float = 76.0

    gear_position: int = 0      # P, R, N, D
    drive_gear: int = 1
    trans_status: int = 0       # 0=NORMAL, 1=SHIFTING, 2=FAULT
    shift_timer: float = 0.0

    battery_voltage_v: float = 14.1
    battery_soc_pct: float = 94.0
    battery_temp_c: float = 28.0
    battery_current_a: float = 12.5
    charging_active: bool = True

    odometer_km: float = 18432.6
    trip_a_km: float = 142.3
    trip_b_km: float = 1284.7

    blinker_phase: bool = False
    blinker_accum: float = 0.0
    heartbeat: int = 0
    speed_limit_warning_kmh: float = 120.0
    fuel_tank_capacity_l: float = 60.0

    # Fault-overridden warning flags
    mil_warning: bool = False
    overheat_warning: bool = False
    coolant_warning: bool = False
    low_fuel_warning: bool = False
    low_voltage_warning: bool = False
    brake_warning: bool = False
    sensor_fault: bool = False
    speed_warning: bool = False
    health_score: int = 100
    active_dtc_count: int = 0

    crank_timer: float = 0.0
    _consumed_l: float = 0.0
    _trip_accum_km: float = 0.0


class VehicleDynamicsSimulator:
    """Computes realistic vehicle physics from driver inputs and active fault injections."""

    def __init__(self) -> None:
        self.inputs = DriverInputs()
        self.state = VehiclePhysicsState()
        self._last_time = time.monotonic()

    def set_engine_running(self, running: bool) -> None:
        if running and not self.state.engine_running:
            self.inputs.ignition_state = 2
            self.inputs.engine_requested = True
            self.state.crank_timer = 0.75
            self.state.ignition_state = 3  # CRANK
            self.state.engine_running = True
        elif not running:
            self.inputs.engine_requested = False
            self.state.engine_running = False
            self.state.crank_timer = 0.0
            self.state.ignition_state = min(self.inputs.ignition_state, 1)

    def set_ignition(self, state: int) -> None:
        state = max(0, min(3, int(state)))
        self.inputs.ignition_state = state
        if state == 0:
            self.inputs.engine_requested = False
            self.state.engine_running = False
            self.state.ignition_state = 0
            self.state.crank_timer = 0.0
        elif state == 1:
            self.inputs.engine_requested = False
            self.state.engine_running = False
            self.state.ignition_state = 1
        elif state == 3:
            self.set_engine_running(True)
        else:
            self.state.ignition_state = 2
            if self.inputs.engine_requested:
                self.state.engine_running = True

    def set_gear(self, gear: int) -> None:
        gear = max(0, min(3, int(gear)))
        if gear != self.inputs.gear_position:
            # Allow shifting from P only when speed is very low
            if gear == 0 and self.state.speed_kmh > 5.0:
                return
            self.inputs.gear_position = gear
            self.state.gear_position = gear
            self.state.shift_timer = 0.35
            self.state.trans_status = 1
            if gear == 3 and self.state.drive_gear < 1:
                self.state.drive_gear = 1
            if gear == 0:
                self.inputs.parking_brake = True

    def refuel(self, pct: float = 100.0) -> None:
        self.state.fuel_level_pct = max(0.0, min(100.0, float(pct)))

    def reset_trip(self, trip: str = "A") -> None:
        if trip.upper() == "A":
            self.state.trip_a_km = 0.0
        elif trip.upper() == "B":
            self.state.trip_b_km = 0.0

    def step(self, dt: float | None = None, faults: Dict[str, bool] | None = None) -> VehiclePhysicsState:
        now = time.monotonic()
        if dt is None:
            dt = max(0.001, min(0.1, now - self._last_time))
        self._last_time = now
        faults = faults or {}

        s = self.state
        inp = self.inputs

        # Cranking sequence
        if s.crank_timer > 0:
            s.crank_timer = max(0.0, s.crank_timer - dt)
            s.ignition_state = 3 if s.crank_timer > 0 else inp.ignition_state
            if s.crank_timer == 0:
                s.engine_rpm = max(s.engine_rpm, 850.0)

        # Blinker 1.5 Hz phase (on 0.33s / off 0.33s)
        if inp.left_indicator or inp.right_indicator or inp.hazard_lights:
            s.blinker_accum += dt
            if s.blinker_accum >= 0.35:
                s.blinker_accum = 0.0
                s.blinker_phase = not s.blinker_phase
        else:
            s.blinker_accum = 0.0
            s.blinker_phase = False

        # Fuel depletion stops the engine
        if s.fuel_level_pct <= 0.05 and s.engine_running:
            s.engine_running = False
            inp.engine_requested = False

        throttle = max(0.0, min(100.0, inp.accelerator_pct)) / 100.0
        brake = max(0.0, min(100.0, inp.brake_pct)) / 100.0
        gear = inp.gear_position
        s.gear_position = gear

        # Shift timer update
        if s.shift_timer > 0:
            s.shift_timer = max(0.0, s.shift_timer - dt)
            s.trans_status = 1 if s.shift_timer > 0 else 0
        else:
            s.trans_status = 0

        # Longitudinal dynamics
        speed_ms = s.speed_kmh / 3.6
        accel_ms2 = 0.0

        # Aerodynamic drag + rolling resistance
        drag_ms2 = 0.00042 * (speed_ms ** 2) + (0.14 if speed_ms > 0.05 else 0.0)
        brake_decel = brake * 9.8 + (4.5 if inp.parking_brake and speed_ms > 0.05 else 0.0)

        if s.engine_running and s.crank_timer <= 0:
            if gear == 3:  # Drive
                max_speed = 240.0
                ratio = GEAR_RATIOS[s.drive_gear]
                drive_force = throttle * (2.6 + ratio * 1.15) * (1.2 if inp.sport_mode else 1.0)
                if throttle < 0.03 and brake < 0.05 and not inp.parking_brake and s.speed_kmh < 8.0:
                    drive_force = 0.35  # idle creep
                accel_ms2 = drive_force - drag_ms2 - brake_decel
                if inp.parking_brake and throttle < 0.35:
                    accel_ms2 = min(accel_ms2, -brake_decel)
                if s.speed_kmh >= max_speed and accel_ms2 > 0:
                    accel_ms2 = 0.0
            elif gear == 1:  # Reverse (capped at 40 km/h)
                drive_force = throttle * 3.0 if s.speed_kmh < 40.0 else 0.0
                accel_ms2 = drive_force - drag_ms2 - brake_decel
            else:  # Park or Neutral
                accel_ms2 = -drag_ms2 - brake_decel
        else:
            accel_ms2 = -drag_ms2 - brake_decel

        new_speed_ms = max(0.0, speed_ms + accel_ms2 * dt)
        s.speed_kmh = min(240.0, new_speed_ms * 3.6)
        if s.speed_kmh < 0.15 and throttle < 0.02:
            s.speed_kmh = 0.0

        # ABS activates during hard braking at speed
        s.abs_active = brake > 0.72 and s.speed_kmh > 18.0
        s.traction_control = throttle > 0.85 and gear == 3 and s.speed_kmh < 35.0 and not inp.parking_brake

        # Wheel speeds differ slightly with steering angle
        steer_rad = math.radians(inp.steering_angle_deg / 16.0)
        diff = math.sin(steer_rad) * 0.06 * s.speed_kmh
        s.wheel_speed_fl = max(0.0, s.speed_kmh - diff)
        s.wheel_speed_fr = max(0.0, s.speed_kmh + diff)

        # Engine RPM & automatic gear shifting
        if not s.engine_running:
            target_rpm = 0.0
            s.engine_rpm += (target_rpm - s.engine_rpm) * min(1.0, dt * 6.5)
            if s.engine_rpm < 5.0:
                s.engine_rpm = 0.0
            s.engine_load_pct = 0.0
            s.torque_nm = 0.0
            s.fuel_rate_lph = 0.0
            s.oil_pressure_kpa = 0.0
        elif s.crank_timer > 0:
            s.engine_rpm = 260.0 + (0.75 - s.crank_timer) * 600.0
            s.engine_load_pct = 35.0
            s.torque_nm = 40.0
            s.fuel_rate_lph = 1.6
            s.oil_pressure_kpa = 120.0
        else:
            idle_rpm = 950.0 if inp.sport_mode else 800.0
            if gear in (0, 2):  # P or N: free revving
                target_rpm = idle_rpm + throttle * 6700.0
                s.drive_gear = 1
            elif gear == 1:  # Reverse
                target_rpm = idle_rpm + s.speed_kmh * 95.0 + throttle * 1100.0
            else:  # Drive (D)
                ratio = GEAR_RATIOS[s.drive_gear]
                wheel_rpm = (s.speed_kmh / 3.6) / (2 * math.pi * 0.315) * 60.0
                coupled_rpm = wheel_rpm * ratio * 3.45
                target_rpm = max(idle_rpm + throttle * 950.0, coupled_rpm + throttle * 450.0)

                # Automatic shift logic
                upshift = 5400.0 if inp.sport_mode else UPSHIFT_RPM
                if throttle > 0.8:
                    upshift = 6400.0
                if target_rpm > upshift and s.drive_gear < 6 and s.shift_timer <= 0:
                    s.drive_gear += 1
                    s.shift_timer = 0.25
                    s.trans_status = 1
                elif target_rpm < DOWNSHIFT_RPM and s.drive_gear > 1 and s.shift_timer <= 0:
                    s.drive_gear -= 1
                    s.shift_timer = 0.22
                    s.trans_status = 1

            target_rpm = min(7950.0, target_rpm)
            resp_rate = 10.5 if gear in (0, 2) else 7.2
            s.engine_rpm += (target_rpm - s.engine_rpm) * min(1.0, dt * resp_rate)

            s.engine_load_pct = min(100.0, 11.0 + throttle * 82.0 + (s.engine_rpm / 8000.0) * 14.0)
            rpm_factor = math.sin(min(1.0, s.engine_rpm / 6200.0) * math.pi * 0.8)
            s.torque_nm = max(0.0, (25.0 + throttle * 340.0) * max(0.25, rpm_factor))
            s.fuel_rate_lph = 0.75 + (s.engine_rpm / 8000.0) * 14.5 + throttle * 16.0
            s.oil_pressure_kpa = 180.0 + (s.engine_rpm / 8000.0) * 380.0

        # Fuel consumption integration (scaled slightly for visible simulation)
        fuel_l = (s.fuel_rate_lph / 3600.0) * dt * 8.0
        s.fuel_level_pct = max(0.0, s.fuel_level_pct - (fuel_l / s.fuel_tank_capacity_l) * 100.0)
        if faults.get("low_fuel"):
            s.fuel_level_pct = min(s.fuel_level_pct, 8.5)

        dist_km = (s.speed_kmh / 3600.0) * dt
        s.odometer_km += dist_km
        s.trip_a_km += dist_km
        s.trip_b_km += dist_km
        s._consumed_l += fuel_l / 8.0
        s._trip_accum_km += dist_km

        if s.speed_kmh > 5.0 and s.fuel_rate_lph > 0.1:
            inst_l100 = (s.fuel_rate_lph / s.speed_kmh) * 100.0
            inst_l100 = max(3.2, min(28.0, inst_l100))
            s.avg_consumption_l100km += (inst_l100 - s.avg_consumption_l100km) * min(1.0, dt * 0.25)
        est_l = (s.fuel_level_pct / 100.0) * s.fuel_tank_capacity_l
        s.range_km = max(0.0, (est_l / max(4.0, s.avg_consumption_l100km)) * 100.0)

        # Temperatures
        if faults.get("engine_overheat"):
            target_coolant = 122.0
            target_oil = 136.0
        elif s.engine_running:
            target_coolant = 89.0 + (s.engine_load_pct / 100.0) * 14.0
            target_oil = 94.0 + (s.engine_load_pct / 100.0) * 18.0
        else:
            target_coolant = max(s.outside_temp_c, 32.0)
            target_oil = max(s.outside_temp_c, 30.0)

        cool_rate = 1.4 if faults.get("engine_overheat") else 0.18
        s.coolant_temp_c += (target_coolant - s.coolant_temp_c) * min(1.0, dt * cool_rate)
        s.oil_temp_c += (target_oil - s.oil_temp_c) * min(1.0, dt * cool_rate * 0.8)
        target_trans = 72.0 + (s.speed_kmh / 240.0) * 28.0 if s.engine_running else s.outside_temp_c
        s.trans_temp_c += (target_trans - s.trans_temp_c) * min(1.0, dt * 0.2)

        # Battery & alternator
        if faults.get("low_battery"):
            target_v = 10.6
            s.charging_active = False
            s.battery_current_a = -22.5
            s.battery_soc_pct = max(18.0, s.battery_soc_pct - dt * 0.8)
        elif s.engine_running and s.crank_timer <= 0:
            target_v = 14.15 - (0.15 if inp.headlight_on else 0.0) - (0.12 if inp.high_beam else 0.0)
            s.charging_active = True
            s.battery_current_a = 8.5 + (s.engine_rpm / 8000.0) * 14.0
            s.battery_soc_pct = min(100.0, s.battery_soc_pct + dt * 0.05)
        elif s.crank_timer > 0:
            target_v = 11.4
            s.charging_active = False
            s.battery_current_a = -140.0
        else:
            target_v = 12.45 - (0.35 if inp.headlight_on else 0.0)
            s.charging_active = False
            s.battery_current_a = -6.5 if inp.headlight_on else -0.8
        s.battery_voltage_v += (target_v - s.battery_voltage_v) * min(1.0, dt * 2.0)

        # Warnings & health
        s.coolant_warning = s.coolant_temp_c >= 110.0 or bool(faults.get("engine_overheat"))
        s.overheat_warning = s.coolant_temp_c >= 115.0 or bool(faults.get("engine_overheat"))
        s.low_fuel_warning = s.fuel_level_pct <= 12.0 or bool(faults.get("low_fuel"))
        s.low_voltage_warning = s.battery_voltage_v < 11.8 or bool(faults.get("low_battery"))
        s.sensor_fault = bool(faults.get("sensor_malfunction"))
        s.mil_warning = s.sensor_fault or s.overheat_warning or bool(faults.get("invalid_signal"))
        s.brake_warning = bool(faults.get("sensor_malfunction")) and brake > 0.2
        s.speed_warning = s.speed_kmh >= s.speed_limit_warning_kmh

        # Rolling heartbeat
        s.heartbeat = (s.heartbeat + 1) % 256
        return s
