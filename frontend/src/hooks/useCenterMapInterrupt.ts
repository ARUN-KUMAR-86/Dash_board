import { useEffect, useRef, useState } from 'react'
import { DecodedSignals } from '../types/telemetry'

const RETURN_DELAY_MS = 3000

export interface MapInterruptState {
  /** True when the original vehicle/PRND screen should be shown over the map */
  showingVehicle: boolean
  /** 0..1 remaining countdown fraction for returning to map */
  remainingPct: number
  /** Remaining seconds rounded up (1..3) */
  remainingSec: number
  /** Short label describing what interrupted the map (e.g. "GEAR D", "LEFT TURN") */
  reason: string | null
}

interface Snapshot {
  gear: number
  driveGear: number
  left: boolean
  right: boolean
  hazard: boolean
  headlight: boolean
  highBeam: boolean
  doorFL: boolean
  doorFR: boolean
  doorRL: boolean
  doorRR: boolean
  trunk: boolean
  seatbelt: boolean
  parkBrake: boolean
  engine: boolean
  ignition: number
  mode: number
  abs: boolean
  brakeWarn: boolean
  mil: boolean
  overheat: boolean
  coolantWarn: boolean
  lowFuel: boolean
  lowVolt: boolean
  speedWarn: boolean
  hasTimeout: boolean
}

function takeSnapshot(s: DecodedSignals, hasTimeout: boolean): Snapshot {
  return {
    gear: s.gear_position,
    driveGear: s.drive_gear,
    left: s.left_indicator,
    right: s.right_indicator,
    hazard: s.hazard_lights,
    headlight: s.headlight_on,
    highBeam: s.high_beam,
    doorFL: s.door_fl,
    doorFR: s.door_fr,
    doorRL: s.door_rl,
    doorRR: s.door_rr,
    trunk: s.trunk_open,
    seatbelt: s.seatbelt_fastened,
    parkBrake: s.parking_brake,
    engine: s.engine_running,
    ignition: s.ignition_state,
    mode: s.cluster_mode,
    abs: s.abs_active,
    brakeWarn: s.brake_warning,
    mil: s.mil_warning,
    overheat: s.overheat_warning,
    coolantWarn: s.coolant_warning,
    lowFuel: s.low_fuel_warning,
    lowVolt: s.low_voltage_warning,
    speedWarn: s.speed_warning,
    hasTimeout,
  }
}

const GEAR_LABEL = ['P', 'R', 'N', 'D']
const MODE_LABEL = ['COMFORT', 'SPORT', 'ECO']

function detectChangeReason(prev: Snapshot, next: Snapshot): string | null {
  if (prev.gear !== next.gear) return `GEAR ${GEAR_LABEL[next.gear] ?? next.gear}`
  if (prev.left !== next.left) return next.left ? 'LEFT TURN' : 'INDICATOR OFF'
  if (prev.right !== next.right) return next.right ? 'RIGHT TURN' : 'INDICATOR OFF'
  if (prev.hazard !== next.hazard) return next.hazard ? 'HAZARDS ON' : 'HAZARDS OFF'
  if (prev.doorFL !== next.doorFL || prev.doorFR !== next.doorFR || prev.doorRL !== next.doorRL || prev.doorRR !== next.doorRR) {
    return 'DOOR STATUS'
  }
  if (prev.trunk !== next.trunk) return next.trunk ? 'TRUNK OPEN' : 'TRUNK CLOSED'
  if (prev.seatbelt !== next.seatbelt) return next.seatbelt ? 'SEATBELT OK' : 'SEATBELT ALERT'
  if (prev.highBeam !== next.highBeam) return next.highBeam ? 'HIGH BEAM' : 'LOW BEAM'
  if (prev.headlight !== next.headlight) return next.headlight ? 'LIGHTS ON' : 'LIGHTS OFF'
  if (prev.parkBrake !== next.parkBrake) return next.parkBrake ? 'PARK BRAKE' : 'BRAKE RELEASE'
  if (prev.engine !== next.engine) return next.engine ? 'ENGINE ON' : 'ENGINE OFF'
  if (prev.ignition !== next.ignition) return 'IGNITION'
  if (prev.mode !== next.mode) return `${MODE_LABEL[next.mode] ?? 'MODE'} MODE`
  if (prev.abs !== next.abs && next.abs) return 'ABS ACTIVE'
  if (prev.brakeWarn !== next.brakeWarn && next.brakeWarn) return 'BRAKE WARN'
  if (prev.mil !== next.mil && next.mil) return 'CHECK ENGINE'
  if ((prev.overheat !== next.overheat && next.overheat) || (prev.coolantWarn !== next.coolantWarn && next.coolantWarn)) {
    return 'COOLANT ALERT'
  }
  if (prev.lowFuel !== next.lowFuel && next.lowFuel) return 'LOW FUEL'
  if (prev.lowVolt !== next.lowVolt && next.lowVolt) return 'LOW BATTERY'
  if (prev.speedWarn !== next.speedWarn && next.speedWarn) return 'SPEED LIMIT'
  if (prev.hasTimeout !== next.hasTimeout && next.hasTimeout) return 'CAN TIMEOUT'
  if (prev.driveGear !== next.driveGear && next.gear === 3) return `GEAR D${next.driveGear}`
  return null
}

/**
 * Watches vehicle state while Google Map is enabled inside the center square.
 * On any PRND, indicator, light, door, mode, engine, or warning change,
 * immediately reveals the original vehicle screen and returns to the map
 * 3 seconds after the last change.
 */
export function useCenterMapInterrupt(
  mapEnabled: boolean,
  signals: DecodedSignals,
  hasTimeout: boolean
): MapInterruptState {
  const prevSnapRef = useRef<Snapshot | null>(null)
  const deadlineRef = useRef<number | null>(null)
  const timerRef = useRef<number | null>(null)

  const [state, setState] = useState<MapInterruptState>({
    showingVehicle: false,
    remainingPct: 0,
    remainingSec: 0,
    reason: null,
  })

  const clearTick = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
  }

  useEffect(() => {
    const snap = takeSnapshot(signals, hasTimeout)
    const prev = prevSnapRef.current
    prevSnapRef.current = snap

    if (!mapEnabled) {
      deadlineRef.current = null
      clearTick()
      if (state.showingVehicle || state.reason !== null) {
        setState({ showingVehicle: false, remainingPct: 0, remainingSec: 0, reason: null })
      }
      return
    }

    if (!prev) return

    const reason = detectChangeReason(prev, snap)
    if (!reason) return

    deadlineRef.current = performance.now() + RETURN_DELAY_MS
    setState({
      showingVehicle: true,
      remainingPct: 100,
      remainingSec: 3,
      reason,
    })

    clearTick()
    timerRef.current = window.setInterval(() => {
      const deadline = deadlineRef.current
      if (deadline === null) {
        clearTick()
        return
      }
      const left = deadline - performance.now()
      if (left <= 0) {
        deadlineRef.current = null
        clearTick()
        setState({
          showingVehicle: false,
          remainingPct: 0,
          remainingSec: 0,
          reason: null,
        })
      } else {
        setState((cur) => ({
          showingVehicle: true,
          remainingPct: Math.max(0, Math.min(100, (left / RETURN_DELAY_MS) * 100)),
          remainingSec: Math.ceil(left / 1000),
          reason: cur.reason,
        }))
      }
    }, 60)
  })

  useEffect(() => {
    return () => clearTick()
  }, [])

  return state
}
