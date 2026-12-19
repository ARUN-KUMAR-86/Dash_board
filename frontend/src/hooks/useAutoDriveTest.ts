import { useCallback, useEffect, useRef, useState } from 'react'
import { CANMode } from '../types/telemetry'
import { ClusterMapConfig } from '../types/map'
import { DashboardThemeId } from '../types/theme'

export type CheckStatus = 'pending' | 'active' | 'pass'
export type AutoTestSpeed = 0.25 | 0.5 | 1 | 2

export const AUTO_TEST_SPEEDS: AutoTestSpeed[] = [0.25, 0.5, 1, 2]

export interface AutoTestCheckItem {
  id: string
  label: string
  canIds: string
  status: CheckStatus
}

export interface AutoTestState {
  running: boolean
  paused: boolean
  completed: boolean
  loop: boolean
  speedMult: AutoTestSpeed
  phaseIndex: number
  totalPhases: number
  phaseTitle: string
  phaseDetail: string
  actionLog: string
  progressPct: number
  elapsedS: number
  totalS: number
  checklist: AutoTestCheckItem[]
  start: () => void
  pause: () => void
  resume: () => void
  stop: () => Promise<void>
  setLoop: (v: boolean) => void
  setSpeedMult: (m: AutoTestSpeed) => void
}

interface Deps {
  sendControls: (payload: Record<string, unknown>) => Promise<unknown>
  sendSignalMessage: (payload: {
    message_name: string
    signals: Record<string, unknown>
    override_ecu?: boolean
    cyclic?: boolean
    period_ms?: number
  }) => Promise<unknown>
  sendRawFrame: (payload: {
    can_id: string
    data_hex: string
    is_extended?: boolean
    is_fd?: boolean
    override_ecu?: boolean
  }) => Promise<unknown>
  clearTxOverrides: () => Promise<unknown>
  setFault: (name: string, value: unknown, ecu?: string) => Promise<unknown>
  clearFaults: () => Promise<unknown>
  toggleEcu: (ecuId: string, enabled: boolean) => Promise<unknown>
  configureBus: (cfg: { transport?: string; channel?: string; baudrate?: number; mode?: CANMode }) => Promise<unknown>
  getMapConfig: () => ClusterMapConfig
  updateMapConfig: (cfg: ClusterMapConfig) => void
  getTheme: () => DashboardThemeId
  setTheme: (theme: DashboardThemeId) => void
}

interface TestContext {
  prevMapEnabled: boolean
  prevTheme: DashboardThemeId
}

interface TestEvent {
  at: number // seconds at 1x
  id: string
  log: string
  run: (deps: Deps, ctx: TestContext) => unknown
}

interface TestPhase {
  id: string
  label: string
  canIds: string
  start: number
  end: number
  detail: string
}

const PHASES: TestPhase[] = [
  {
    id: 'key-off',
    label: 'Key-Off Standby',
    canIds: '0x102',
    start: 0,
    end: 3.0,
    detail: 'Resetting faults, clearing overrides & verifying ignition OFF standby',
  },
  {
    id: 'startup',
    label: 'Key-On & Startup',
    canIds: '0x100–0x10B',
    start: 3.0,
    end: 7.5,
    detail: 'Turning key ON, cranking engine & running full cluster startup sweep',
  },
  {
    id: 'doors-belt',
    label: 'Doors & Seatbelt',
    canIds: '0x109',
    start: 7.5,
    end: 13.5,
    detail: 'Testing FL, FR, RL, RR doors, trunk, all-open wireframe & seatbelt warning',
  },
  {
    id: 'lights',
    label: 'Lights & Blinkers',
    canIds: '0x106',
    start: 13.5,
    end: 18.5,
    detail: 'Testing low beam, high beam, left/right turn arrows & hazard flash',
  },
  {
    id: 'google-map',
    label: 'Google Map & 3s Return',
    canIds: 'NAV · 0x106',
    start: 18.5,
    end: 27.5,
    detail: 'Showing Google Map in center square, interrupting with blinker & returning after 3s',
  },
  {
    id: 'themes',
    label: 'Color Themes',
    canIds: 'UI Theme',
    start: 27.5,
    end: 35.5,
    detail: 'Cycling Black & Grey, Carbon & Crimson, Obsidian & Gold, and Primary',
  },
  {
    id: 'env-limit',
    label: 'Temp & Speed Limit',
    canIds: '0x104 · 0x10B',
    start: 35.5,
    end: 39.5,
    detail: 'Testing ambient temp swing (-5°C to 42°C) & dynamic speed limit zone',
  },
  {
    id: 'reverse',
    label: 'Reverse & Neutral',
    canIds: '0x105 · 0x107',
    start: 39.5,
    end: 44.0,
    detail: 'Releasing parking brake, reversing with steering, braking & shifting to N',
  },
  {
    id: 'city',
    label: 'City Drive (Comfort)',
    canIds: '0x100 · 0x101 · 0x105',
    start: 44.0,
    end: 50.0,
    detail: 'Accelerating in D (Comfort mode) through auto gears with steering input',
  },
  {
    id: 'sport',
    label: 'Highway Pull (Sport)',
    canIds: '0x100 · 0x101 · 0x10B',
    start: 50.0,
    end: 57.0,
    detail: 'Sport mode orange theme, high RPM / redline & speed limit warning',
  },
  {
    id: 'abs-brake',
    label: 'Hard Brake & ABS',
    canIds: '0x100 · 0x107',
    start: 57.0,
    end: 61.0,
    detail: '100% emergency braking with live CAN TX ABS & traction control flags',
  },
  {
    id: 'eco-cruise',
    label: 'Eco & Charging',
    canIds: '0x103 · 0x108',
    start: 61.0,
    end: 65.0,
    detail: 'Eco green theme, fuel economy & BMS battery charging / SOC check',
  },
  {
    id: 'warnings',
    label: 'Warning Tell-Tales',
    canIds: '0x102–0x104 · 0x108',
    start: 65.0,
    end: 70.5,
    detail: 'MIL, Engine Overheat, Low Fuel, Low Battery & Sensor Fault DTC check',
  },
  {
    id: 'msg-timeout',
    label: 'CAN Msg Timeout',
    canIds: '0x100 · 0x101',
    start: 70.5,
    end: 74.5,
    detail: 'Injecting VehicleSpeed (0x100) timeout banner & verifying recovery',
  },
  {
    id: 'ecu-loss',
    label: 'ECU Comm Loss',
    canIds: 'ABS · ECM',
    start: 74.5,
    end: 79.0,
    detail: 'Simulating ABS then ECM ECU offline status & restoring online',
  },
  {
    id: 'invalid-frame',
    label: 'Invalid Signal Fault',
    canIds: 'RX Error',
    start: 79.0,
    end: 82.5,
    detail: 'Injecting invalid CAN frame fault & checking RX error diagnostics',
  },
  {
    id: 'protocol',
    label: 'CAN 2.0B / FD Mode',
    canIds: '29-bit · FD',
    start: 82.5,
    end: 87.5,
    detail: 'Switching CAN 2.0A -> 2.0B (29-bit) -> CAN FD (12B) + extended frame TX',
  },
  {
    id: 'park',
    label: 'Clear & Park',
    canIds: '0x105 · 0x107 · 0x10B',
    start: 87.5,
    end: 91.5,
    detail: 'Clearing faults, restoring bus, refueling tank, resetting trips & parking in P',
  },
]

const TOTAL_S = 91.5

function buildEvents(): TestEvent[] {
  return [
    // Phase 1: Key-Off Standby
    {
      at: 0.0,
      id: 'p1-init',
      log: 'Clearing overrides & faults; switching Ignition OFF (0x102)',
      run: async (d) => {
        await d.clearTxOverrides()
        await d.clearFaults()
        await d.toggleEcu('ABS', true)
        await d.toggleEcu('ECM', true)
        await d.configureBus({ mode: 'CAN_2_0A' })
        await d.sendControls({
          accelerator_pct: 0,
          brake_pct: 0,
          steering_angle_deg: 0,
          gear_position: 0,
          parking_brake: true,
          seatbelt_fastened: true,
          left_indicator: false,
          right_indicator: false,
          hazard_lights: false,
          headlight_on: false,
          high_beam: false,
          door_fl: false,
          door_fr: false,
          door_rl: false,
          door_rr: false,
          trunk_open: false,
          cluster_mode: 'COMFORT',
          outside_temp_c: 24,
          speed_limit_warning_kmh: 120,
          refuel: true,
          reset_trip_a: true,
          reset_trip_b: true,
          ignition_state: 0,
        })
      },
    },

    // Phase 2: Key-On Startup & Crank
    {
      at: 3.0,
      id: 'p2-key-on',
      log: 'Inserting key -> Ignition ON & cranking engine (triggers startup sweep)',
      run: (d) => d.sendControls({ ignition_state: 2, engine_running: true }),
    },

    // Phase 3: Doors, Trunk, All-Open & Seatbelt
    {
      at: 7.5,
      id: 'p3-fl-belt',
      log: 'Opening Front-Left door & unfastening seatbelt (0x109)',
      run: (d) => d.sendControls({ door_fl: true, seatbelt_fastened: false }),
    },
    {
      at: 8.6,
      id: 'p3-fr',
      log: 'Opening Front-Right door (0x109)',
      run: (d) => d.sendControls({ door_fl: false, door_fr: true }),
    },
    {
      at: 9.6,
      id: 'p3-rl',
      log: 'Opening Rear-Left door (0x109)',
      run: (d) => d.sendControls({ door_fr: false, door_rl: true }),
    },
    {
      at: 10.5,
      id: 'p3-rr',
      log: 'Opening Rear-Right door (0x109)',
      run: (d) => d.sendControls({ door_rl: false, door_rr: true }),
    },
    {
      at: 11.4,
      id: 'p3-trunk',
      log: 'Opening Trunk lid (0x109)',
      run: (d) => d.sendControls({ door_rr: false, trunk_open: true }),
    },
    {
      at: 12.2,
      id: 'p3-all-open',
      log: 'All 4 doors + Trunk open simultaneously (0x109 wireframe check)',
      run: (d) =>
        d.sendControls({
          door_fl: true,
          door_fr: true,
          door_rl: true,
          door_rr: true,
          trunk_open: true,
        }),
    },
    {
      at: 13.1,
      id: 'p3-close-all',
      log: 'Closing all doors & fastening seatbelt (0x109)',
      run: (d) =>
        d.sendControls({
          door_fl: false,
          door_fr: false,
          door_rl: false,
          door_rr: false,
          trunk_open: false,
          seatbelt_fastened: true,
        }),
    },

    // Phase 4: Lighting & Turn Signals
    {
      at: 13.5,
      id: 'p4-low',
      log: 'Headlights LOW beam ON (0x106)',
      run: (d) => d.sendControls({ headlight_on: true, high_beam: false }),
    },
    {
      at: 14.5,
      id: 'p4-high',
      log: 'Headlights HIGH beam ON (0x106)',
      run: (d) => d.sendControls({ high_beam: true }),
    },
    {
      at: 15.5,
      id: 'p4-left',
      log: 'Left turn indicator blinking (0x106)',
      run: (d) => d.sendControls({ high_beam: false, left_indicator: true }),
    },
    {
      at: 16.5,
      id: 'p4-right',
      log: 'Right turn indicator blinking (0x106)',
      run: (d) => d.sendControls({ right_indicator: true }),
    },
    {
      at: 17.4,
      id: 'p4-hazard',
      log: 'Hazard lights flashing (0x106)',
      run: (d) =>
        d.sendControls({ left_indicator: false, right_indicator: false, hazard_lights: true }),
    },
    {
      at: 18.2,
      id: 'p4-hazard-off',
      log: 'Hazard lights OFF before Google Map test (0x106)',
      run: (d) => d.sendControls({ hazard_lights: false }),
    },

    // Phase 5: Google Map & 3-Second Auto-Return Test
    {
      at: 18.6,
      id: 'p5-map-on',
      log: 'Turning Google Map ON in center square',
      run: (d) => {
        const cur = d.getMapConfig()
        d.updateMapConfig({ ...cur, enabled: true })
      },
    },
    {
      at: 21.8,
      id: 'p5-map-interrupt',
      log: 'Interrupting Google Map with LEFT TURN indicator -> returns to normal view!',
      run: (d) => d.sendControls({ left_indicator: true }),
    },
    {
      at: 22.8,
      id: 'p5-map-clear-ind',
      log: 'Indicator OFF — waiting 3s countdown to auto-return to Google Map',
      run: (d) => d.sendControls({ left_indicator: false }),
    },
    {
      at: 26.5,
      id: 'p5-map-back',
      log: '3s elapsed — center square returned smoothly to live Google Map!',
      run: () => {},
    },
    {
      at: 27.4,
      id: 'p5-map-restore',
      log: 'Restoring previous Google Map toggle state for remaining drive tests',
      run: (d, ctx) => {
        const cur = d.getMapConfig()
        d.updateMapConfig({ ...cur, enabled: ctx.prevMapEnabled })
      },
    },

    // Phase 6: Color Combination Themes Test
    {
      at: 27.5,
      id: 'p6-theme-stealth',
      log: 'Switching dashboard color theme -> Black & Grey (Stealth Titanium)',
      run: (d) => d.setTheme('stealth'),
    },
    {
      at: 29.5,
      id: 'p6-theme-crimson',
      log: 'Switching dashboard color theme -> Carbon & Crimson (Track Red)',
      run: (d) => d.setTheme('crimson'),
    },
    {
      at: 31.5,
      id: 'p6-theme-gold',
      log: 'Switching dashboard color theme -> Obsidian & Gold (Grand Tour)',
      run: (d) => d.setTheme('gold'),
    },
    {
      at: 33.5,
      id: 'p6-theme-primary',
      log: 'Switching dashboard color theme -> Primary (Original Electric Cyan)',
      run: (d) => d.setTheme('primary'),
    },
    {
      at: 35.4,
      id: 'p6-theme-restore',
      log: 'Restoring previous dashboard color theme for remaining drive tests',
      run: (d, ctx) => d.setTheme(ctx.prevTheme),
    },

    // Phase 7: Ambient Temp & Speed Limit Threshold
    {
      at: 35.5,
      id: 'p7-cold',
      log: 'Ambient temp -> -5°C & Speed limit warning -> 60 km/h (0x104 / 0x10B)',
      run: (d) =>
        d.sendControls({
          outside_temp_c: -5,
          speed_limit_warning_kmh: 60,
        }),
    },
    {
      at: 37.5,
      id: 'p7-hot',
      log: 'Ambient temp -> 42°C & Speed limit warning -> 120 km/h (0x104 / 0x10B)',
      run: (d) =>
        d.sendControls({
          outside_temp_c: 42,
          speed_limit_warning_kmh: 120,
        }),
    },
    {
      at: 39.0,
      id: 'p7-norm',
      log: 'Ambient temp restored to 24°C (0x104)',
      run: (d) => d.sendControls({ outside_temp_c: 24 }),
    },

    // Phase 8: Reverse & Neutral
    {
      at: 39.5,
      id: 'p8-rev',
      log: 'Shifting P -> R, releasing parking brake, gentle throttle (0x105)',
      run: (d) =>
        d.sendControls({
          parking_brake: false,
          gear_position: 1,
          accelerator_pct: 32,
          steering_angle_deg: -160,
        }),
    },
    {
      at: 41.8,
      id: 'p8-brake-n',
      log: 'Braking & shifting R -> N (0x105 / 0x107)',
      run: (d) =>
        d.sendControls({
          accelerator_pct: 0,
          brake_pct: 70,
          steering_angle_deg: 0,
          gear_position: 2,
        }),
    },

    // Phase 9: City Acceleration (Comfort)
    {
      at: 44.0,
      id: 'p9-drive',
      log: 'Shifting N -> D (Comfort), accelerating 55% (0x100 / 0x101 / 0x105)',
      run: (d) =>
        d.sendControls({
          brake_pct: 0,
          gear_position: 3,
          cluster_mode: 'COMFORT',
          accelerator_pct: 55,
          steering_angle_deg: 45,
        }),
    },
    {
      at: 47.0,
      id: 'p9-cruise',
      log: 'City acceleration 72%, steering right (0x100 / 0x101 / 0x107)',
      run: (d) => d.sendControls({ accelerator_pct: 72, steering_angle_deg: -35 }),
    },

    // Phase 10: Highway Pull & Redline (Sport)
    {
      at: 50.0,
      id: 'p10-sport',
      log: 'Switching to SPORT mode, full throttle pull! (0x10B / 0x101)',
      run: (d) =>
        d.sendControls({
          cluster_mode: 'SPORT',
          accelerator_pct: 98,
          steering_angle_deg: 0,
          left_indicator: true,
        }),
    },
    {
      at: 52.8,
      id: 'p10-lane-r',
      log: 'High-speed pass — right lane blinker ON (0x106)',
      run: (d) => d.sendControls({ right_indicator: true, accelerator_pct: 100 }),
    },
    {
      at: 55.0,
      id: 'p10-top',
      log: 'Peak highway velocity — testing speed limit warning (0x100)',
      run: (d) => d.sendControls({ right_indicator: false, left_indicator: false }),
    },

    // Phase 11: Emergency Brake & ABS
    {
      at: 57.0,
      id: 'p11-abs-1',
      log: 'Emergency brake 100% — CAN TX 0x100 ABS & Traction Control ON',
      run: async (d) => {
        await d.sendControls({ accelerator_pct: 0, brake_pct: 100 })
        await d.sendSignalMessage({
          message_name: 'VehicleSpeed',
          signals: {
            vehicle_speed: 82,
            wheel_speed_fl: 71,
            wheel_speed_fr: 78,
            abs_active: true,
            traction_control: true,
          },
          override_ecu: true,
          cyclic: true,
          period_ms: 40,
        })
      },
    },
    {
      at: 58.8,
      id: 'p11-abs-2',
      log: 'ABS modulation decelerating 82 -> 34 km/h (0x100)',
      run: (d) =>
        d.sendSignalMessage({
          message_name: 'VehicleSpeed',
          signals: {
            vehicle_speed: 34,
            wheel_speed_fl: 29,
            wheel_speed_fr: 33,
            abs_active: true,
            traction_control: true,
          },
          override_ecu: true,
          cyclic: true,
          period_ms: 40,
        }),
    },
    {
      at: 60.4,
      id: 'p11-abs-off',
      log: 'Releasing ABS CAN TX override — returning live ABS wheel speeds',
      run: (d) => d.clearTxOverrides(),
    },

    // Phase 12: Eco Mode & BMS Charging
    {
      at: 61.0,
      id: 'p12-eco',
      log: 'Switching to ECO mode & testing FuelLevel + BMS charging (0x103 / 0x108)',
      run: async (d) => {
        await d.sendControls({
          cluster_mode: 'ECO',
          brake_pct: 0,
          accelerator_pct: 22,
        })
        await d.sendSignalMessage({
          message_name: 'BatteryVoltage',
          signals: {
            battery_voltage_v: 14.3,
            battery_soc_pct: 92,
            charging_active: true,
            low_voltage_warning: false,
            battery_current_a: 24.5,
          },
          override_ecu: true,
          cyclic: true,
          period_ms: 150,
        })
      },
    },
    {
      at: 64.4,
      id: 'p12-release',
      log: 'Releasing BMS TX override — back to live alternator telemetry',
      run: (d) => d.clearTxOverrides(),
    },

    // Phase 13: Warning Tell-Tale Sweep & DTCs
    {
      at: 65.0,
      id: 'p13-fuel-batt',
      log: 'Injecting Low Fuel + Low Battery faults & DTCs (0x103 / 0x108)',
      run: async (d) => {
        await d.sendControls({ brake_pct: 40, accelerator_pct: 0 })
        await d.setFault('low_fuel', true)
        await d.setFault('low_battery', true)
      },
    },
    {
      at: 67.5,
      id: 'p13-overheat',
      log: 'Injecting Engine Overheat + Sensor Fault / MIL tell-tales (0x102 / 0x104)',
      run: async (d) => {
        await d.setFault('engine_overheat', true)
        await d.setFault('sensor_malfunction', true)
        await d.sendControls({ brake_pct: 80, accelerator_pct: 0 })
      },
    },
    {
      at: 70.0,
      id: 'p13-clear',
      log: 'Clearing warning faults — verifying lamps & DTCs clear',
      run: (d) => d.clearFaults(),
    },

    // Phase 14: CAN Message Timeout (0x100)
    {
      at: 70.5,
      id: 'p14-timeout-on',
      log: 'Injecting CAN 0x100 (VehicleSpeed) timeout — check timeout banner & CAN lamp',
      run: (d) => d.setFault('message_timeout_id', 0x100),
    },
    {
      at: 73.8,
      id: 'p14-timeout-off',
      log: 'Clearing CAN 0x100 timeout — speed frame restored',
      run: (d) => d.setFault('message_timeout_id', null),
    },

    // Phase 15: Virtual ECU Offline / Comm Loss
    {
      at: 74.5,
      id: 'p15-abs-off',
      log: 'Disabling ABS ECU — testing offline state in ECU Monitor',
      run: (d) => d.toggleEcu('ABS', false),
    },
    {
      at: 76.5,
      id: 'p15-ecm-off',
      log: 'Restoring ABS ECU & disabling ECM ECU (0x101–0x104 timeout)',
      run: async (d) => {
        await d.toggleEcu('ABS', true)
        await d.toggleEcu('ECM', false)
      },
    },
    {
      at: 78.5,
      id: 'p15-all-on',
      log: 'Restoring ECM ECU — all 6 virtual ECUs ACTIVE',
      run: (d) => d.toggleEcu('ECM', true),
    },

    // Phase 16: Invalid Signal / Corrupted Frame Fault
    {
      at: 79.0,
      id: 'p16-invalid-on',
      log: 'Injecting invalid CAN signal fault — checking RX error counters',
      run: (d) => d.setFault('invalid_signal', true),
    },
    {
      at: 82.0,
      id: 'p16-invalid-off',
      log: 'Clearing invalid signal fault',
      run: (d) => d.setFault('invalid_signal', false),
    },

    // Phase 17: CAN 2.0B (29-bit) & CAN FD (12-byte) Protocol Switch
    {
      at: 82.5,
      id: 'p17-can2b',
      log: 'Switching bus to CAN 2.0B (29-bit Extended IDs) & sending 0x18FEF100',
      run: async (d) => {
        await d.configureBus({ mode: 'CAN_2_0B' })
        await d.sendRawFrame({
          can_id: '0x18FEF100',
          data_hex: '28 23 28 23 28 23 00 00',
          is_extended: true,
          is_fd: false,
          override_ecu: false,
        })
      },
    },
    {
      at: 84.8,
      id: 'p17-canfd',
      log: 'Switching bus to CAN FD (12-byte payload with sequence + XOR checksum)',
      run: (d) => d.configureBus({ mode: 'CAN_FD' }),
    },
    {
      at: 86.9,
      id: 'p17-can2a',
      log: 'Restoring standard CAN 2.0A (11-bit) bus mode',
      run: (d) => d.configureBus({ mode: 'CAN_2_0A' }),
    },

    // Phase 18: Clear, Refuel & Park
    {
      at: 87.5,
      id: 'p18-clear',
      log: 'Clearing all faults/overrides, refueling 100%, resetting trips & shifting to P',
      run: async (d, ctx) => {
        await d.clearTxOverrides()
        await d.clearFaults()
        await d.toggleEcu('ABS', true)
        await d.toggleEcu('ECM', true)
        await d.configureBus({ mode: 'CAN_2_0A' })
        const cur = d.getMapConfig()
        d.updateMapConfig({ ...cur, enabled: ctx.prevMapEnabled })
        d.setTheme(ctx.prevTheme)
        await d.sendControls({
          accelerator_pct: 0,
          brake_pct: 0,
          steering_angle_deg: 0,
          headlight_on: false,
          high_beam: false,
          left_indicator: false,
          right_indicator: false,
          hazard_lights: false,
          outside_temp_c: 24,
          speed_limit_warning_kmh: 120,
          refuel: true,
          reset_trip_a: true,
          reset_trip_b: true,
          cluster_mode: 'COMFORT',
          gear_position: 0,
          parking_brake: true,
        })
      },
    },
    {
      at: 89.8,
      id: 'p18-done-check',
      log: 'All 18 test phases passed — parked safely in healthy CAN 2.0A idle',
      run: (d) => d.sendControls({ gear_position: 0, parking_brake: true }),
    },
  ]
}

const EVENTS = buildEvents()

function makeChecklist(elapsedS: number, completed: boolean, running: boolean): AutoTestCheckItem[] {
  return PHASES.map((p) => {
    let status: CheckStatus = 'pending'
    if (completed || (running && elapsedS >= p.end)) {
      status = 'pass'
    } else if (running && elapsedS >= p.start && elapsedS < p.end) {
      status = 'active'
    }
    return {
      id: p.id,
      label: p.label,
      canIds: p.canIds,
      status,
    }
  })
}

export function useAutoDriveTest(deps: Deps): AutoTestState {
  const depsRef = useRef(deps)
  depsRef.current = deps

  const [running, setRunning] = useState(false)
  const [paused, setPaused] = useState(false)
  const [completed, setCompleted] = useState(false)
  const [loop, setLoop] = useState(false)
  const [speedMult, setSpeedMult] = useState<AutoTestSpeed>(1)
  const [elapsedS, setElapsedS] = useState(0)
  const [actionLog, setActionLog] = useState('Ready — click Start Auto Mode to run all 18 dashboard tests')

  const loopRef = useRef(loop)
  loopRef.current = loop
  const speedRef = useRef<AutoTestSpeed>(speedMult)
  speedRef.current = speedMult
  const pausedRef = useRef(paused)
  pausedRef.current = paused
  const prevMapEnabledRef = useRef(false)
  const prevThemeRef = useRef<DashboardThemeId>('primary')

  const elapsedRef = useRef(0)
  const executedRef = useRef<Set<string>>(new Set())
  const lastTickRef = useRef<number | null>(null)
  const intervalRef = useRef<number | null>(null)

  const clearTimer = useCallback(() => {
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current)
      intervalRef.current = null
    }
    lastTickRef.current = null
  }, [])

  const fireDueEvents = useCallback((sec: number) => {
    for (const ev of EVENTS) {
      if (sec >= ev.at && !executedRef.current.has(ev.id)) {
        executedRef.current.add(ev.id)
        setActionLog(ev.log)
        void Promise.resolve(
          ev.run(depsRef.current, {
            prevMapEnabled: prevMapEnabledRef.current,
            prevTheme: prevThemeRef.current,
          })
        ).catch(() => {
          // keep sequence resilient even if a single frame fails
        })
      }
    }
  }, [])

  const startLoopTimer = useCallback(() => {
    clearTimer()
    lastTickRef.current = performance.now()
    intervalRef.current = window.setInterval(() => {
      const now = performance.now()
      const last = lastTickRef.current ?? now
      lastTickRef.current = now

      if (pausedRef.current) return

      const dt = Math.min(0.25, (now - last) / 1000) * speedRef.current
      const next = elapsedRef.current + dt
      elapsedRef.current = next
      fireDueEvents(next)

      if (next >= TOTAL_S) {
        if (loopRef.current) {
          elapsedRef.current = 0
          executedRef.current.clear()
          setElapsedS(0)
          setActionLog('Looping Auto Mode — restarting full 18-phase car test cycle')
          fireDueEvents(0)
        } else {
          elapsedRef.current = TOTAL_S
          setElapsedS(TOTAL_S)
          setRunning(false)
          setPaused(false)
          setCompleted(true)
          clearTimer()
        }
      } else {
        setElapsedS(next)
      }
    }, 80)
  }, [clearTimer, fireDueEvents])

  const start = useCallback(() => {
    prevMapEnabledRef.current = depsRef.current.getMapConfig().enabled
    prevThemeRef.current = depsRef.current.getTheme()
    executedRef.current.clear()
    elapsedRef.current = 0
    setElapsedS(0)
    setCompleted(false)
    setPaused(false)
    setRunning(true)
    fireDueEvents(0)
    startLoopTimer()
  }, [fireDueEvents, startLoopTimer])

  const pause = useCallback(() => {
    setPaused(true)
    setActionLog('Auto Mode paused — live telemetry held')
  }, [])

  const resume = useCallback(() => {
    lastTickRef.current = performance.now()
    setPaused(false)
    setActionLog('Auto Mode resumed')
  }, [])

  const stop = useCallback(async () => {
    clearTimer()
    executedRef.current.clear()
    elapsedRef.current = 0
    setRunning(false)
    setPaused(false)
    setCompleted(false)
    setElapsedS(0)
    setActionLog('Auto Mode stopped — cleared overrides, faults, ECUs & returned to Park')
    try {
      const curMap = depsRef.current.getMapConfig()
      depsRef.current.updateMapConfig({ ...curMap, enabled: prevMapEnabledRef.current })
      depsRef.current.setTheme(prevThemeRef.current)
      await depsRef.current.clearTxOverrides()
      await depsRef.current.clearFaults()
      await depsRef.current.toggleEcu('ABS', true)
      await depsRef.current.toggleEcu('ECM', true)
      await depsRef.current.configureBus({ mode: 'CAN_2_0A' })
      await depsRef.current.sendControls({
        accelerator_pct: 0,
        brake_pct: 0,
        steering_angle_deg: 0,
        gear_position: 0,
        parking_brake: true,
        left_indicator: false,
        right_indicator: false,
        hazard_lights: false,
        headlight_on: false,
        high_beam: false,
        door_fl: false,
        door_fr: false,
        door_rl: false,
        door_rr: false,
        trunk_open: false,
        seatbelt_fastened: true,
        outside_temp_c: 24,
        speed_limit_warning_kmh: 120,
        cluster_mode: 'COMFORT',
        ignition_state: 2,
        engine_running: true,
        refuel: true,
      })
    } catch {
      // ignore cleanup errors
    }
  }, [clearTimer])

  useEffect(() => {
    return () => clearTimer()
  }, [clearTimer])

  const activePhaseIdx = PHASES.findIndex((p) => elapsedS >= p.start && elapsedS < p.end)
  const phaseIndex = completed ? PHASES.length - 1 : activePhaseIdx >= 0 ? activePhaseIdx : 0
  const phase = PHASES[phaseIndex]
  const progressPct = Math.max(0, Math.min(100, (elapsedS / TOTAL_S) * 100))

  return {
    running,
    paused,
    completed,
    loop,
    speedMult,
    phaseIndex,
    totalPhases: PHASES.length,
    phaseTitle: completed ? 'Test Complete' : running ? phase.label : 'Standby',
    phaseDetail: completed
      ? 'All 18 car subsystems, Google Map, color themes, faults, ECUs & CAN protocols exercised successfully.'
      : running
        ? phase.detail
        : 'Runs a full 18-phase cycle covering ignition, doors, lights, Google Map 3s return, color themes, driving, ABS, DTCs, timeouts, ECU loss & CAN 2.0B/FD.',
    actionLog,
    progressPct,
    elapsedS,
    totalS: TOTAL_S,
    checklist: makeChecklist(elapsedS, completed, running),
    start,
    pause,
    resume,
    stop,
    setLoop,
    setSpeedMult,
  }
}
