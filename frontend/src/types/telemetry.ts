export type ScreenId =
  | 'dashboard'
  | 'can-tx'
  | 'can-monitor'
  | 'ecu-monitor'
  | 'controls'
  | 'logger'
  | 'diagnostics'

export type CANMode = 'CAN_2_0A' | 'CAN_2_0B' | 'CAN_FD'

export interface DecodedSignals {
  vehicle_speed: number
  wheel_speed_fl: number
  wheel_speed_fr: number
  abs_active: boolean
  traction_control: boolean
  engine_rpm: number
  throttle_pos: number
  engine_load: number
  torque_nm: number
  engine_running: boolean
  ignition_state: number
  ignition_state_label: string
  mil_warning: boolean
  overheat_warning: boolean
  sensor_fault: boolean
  fuel_rate_lph: number
  oil_pressure_kpa: number
  fuel_level_pct: number
  avg_consumption_l100km: number
  range_km: number
  low_fuel_warning: boolean
  coolant_temp_c: number
  oil_temp_c: number
  outside_temp_c: number
  coolant_warning: boolean
  gear_position: number
  gear_position_label: string
  drive_gear: number
  trans_status: number
  trans_status_label: string
  trans_temp_c: number
  sport_mode: boolean
  left_indicator: boolean
  right_indicator: boolean
  hazard_lights: boolean
  headlight_on: boolean
  high_beam: boolean
  blinker_phase: boolean
  brake_pedal_pct: number
  brake_active: boolean
  parking_brake: boolean
  brake_warning: boolean
  steering_angle_deg: number
  brake_pressure_bar: number
  battery_voltage_v: number
  battery_soc_pct: number
  battery_temp_c: number
  charging_active: boolean
  low_voltage_warning: boolean
  battery_current_a: number
  door_fl: boolean
  door_fr: boolean
  door_rl: boolean
  door_rr: boolean
  trunk_open: boolean
  seatbelt_fastened: boolean
  any_door_open: boolean
  seatbelt_warning: boolean
  odometer_km: number
  trip_a_km: number
  trip_b_km: number
  health_score: number
  active_dtc_count: number
  speed_warning: boolean
  cluster_mode: number
  cluster_mode_label: string
  ecu_heartbeat: number
}

export interface CANFrameRecord {
  timestamp: number
  can_id: number
  id_hex: string
  is_extended: boolean
  is_fd: boolean
  is_error: boolean
  dlc: number
  data: string
  data_bytes: string[]
  ecu: string
  message_name: string
  direction: 'TX' | 'RX'
  decoded: Record<string, unknown>
  decoded_summary: string
  freq_hz: number
  sequence: number
}

export interface MessageHealthEntry {
  last_rx_age_ms: number
  timeout: boolean
  invalid: boolean
}

export interface ECUStatus {
  ecu_id: string
  name: string
  role: string
  enabled: boolean
  comm_lost_fault: boolean
  state: 'ACTIVE' | 'OFFLINE' | 'BUS_OFF'
  tx_count: number
  error_count: number
  last_tx_time: number
  messages: string[]
}

export interface DTCEntry {
  code: string
  title: string
  description: string
  ecu: string
  severity: 'INFO' | 'WARNING' | 'CRITICAL'
  status: 'ACTIVE' | 'CLEARED'
  first_seen: number
  last_seen: number
  cleared_at: number | null
  occurrences: number
}

export interface FaultInjectionConfig {
  can_bus_disconnect: boolean
  ecu_comm_loss: Record<string, boolean>
  message_timeout_id: number | null
  invalid_signal: boolean
  low_battery: boolean
  engine_overheat: boolean
  low_fuel: boolean
  sensor_malfunction: boolean
}

export interface ControlsSnapshot {
  accelerator_pct: number
  brake_pct: number
  steering_angle_deg: number
  gear_position: number
  ignition_state: number
  engine_running: boolean
  left_indicator: boolean
  right_indicator: boolean
  hazard_lights: boolean
  headlight_on: boolean
  high_beam: boolean
  parking_brake: boolean
  seatbelt_fastened: boolean
  sport_mode: boolean
  cluster_mode: number
  door_fl: boolean
  door_fr: boolean
  door_rl: boolean
  door_rr: boolean
  trunk_open: boolean
  outside_temp_c: number
  speed_limit_warning_kmh: number
}

export interface ManualTxJob {
  job_id: string
  label: string
  can_id: number
  id_hex: string
  dlc: number
  data_hex: string
  is_extended: boolean
  is_fd: boolean
  period_ms: number
  enabled: boolean
  message_name: string
  signals: Record<string, unknown>
  override_ecu: boolean
  tx_count: number
  last_tx_time: number
}

export interface TelemetryPayload {
  timestamp: number
  sim_time_s: number
  running: boolean
  notice: string | null
  vehicle: {
    signals: DecodedSignals
    timeouts: string[]
    message_health: Record<string, MessageHealthEntry>
    has_timeout: boolean
    any_invalid: boolean
    timestamp: number
  }
  controls: ControlsSnapshot
  bus: {
    transport: string
    connected: boolean
    mode: CANMode
    baudrate: number
    bus_load_pct: number
    frames_per_sec: number
    total_tx: number
    total_rx: number
    tx_errors: number
    rx_errors: number
    decode_errors: number
    invalid_frames: number
    message_frequencies_hz: Record<string, number>
  }
  ecus: ECUStatus[]
  diagnostics: {
    faults: FaultInjectionConfig
    active_dtcs: DTCEntry[]
    cleared_dtcs: DTCEntry[]
    active_count: number
    health_score: number
  }
  logger: {
    buffered: number
    capacity: number
    total_logged: number
    paused: boolean
  }
  tx_studio: {
    suppressed_messages: string[]
    jobs: ManualTxJob[]
    last_tx: (CANFrameRecord & { ok?: boolean }) | null
  }
  recent_frames: CANFrameRecord[]
}
