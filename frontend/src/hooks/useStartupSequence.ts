import { useCallback, useEffect, useRef, useState } from 'react'

export type StartupPhase = 'off' | 'wake' | 'sweep-up' | 'peak' | 'sweep-down' | 'ready' | 'done'

export interface StartupState {
  active: boolean
  phase: StartupPhase
  /** 0..1 overall sequence progress */
  progress: number
  /** 0..1 needle/segment/wing sweep factor during wake/sweep-up/peak */
  sweepRatio: number
  /** 0..1 settle blend factor during sweep-down (0 = at peak 1.0, 1 = at live value) */
  settleBlend: number
  /** 0..1 bar fill factor during wake/sweep-up/peak */
  barRatio: number
  /** True while warning lamps perform OEM bulb check */
  lampCheck: boolean
  /** 0..13 sequential lamp check index */
  lampWaveIndex: number
  /** True during unlock turn-signal confirmation flash */
  blinkConfirm: boolean
  /** 0..3 PRND cascade index, or -1 when idle */
  gearWaveIndex: number
  /** 0..6 ECU self-test checkmarks */
  ecuCheckCount: number
  /** True briefly during wake/sweep for headlight check pulse */
  lightCheck: boolean
  /** Manually trigger/replay the startup sequence */
  triggerStartup: () => void
}

const TOTAL_MS = 3400
const WAKE_END = 560
const SWEEP_UP_END = 1480
const PEAK_END = 1800
const SWEEP_DOWN_END = 2780

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

function easeOutQuart(t: number): number {
  return 1 - Math.pow(1 - t, 4)
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

const IDLE_STATE: Omit<StartupState, 'triggerStartup'> = {
  active: false,
  phase: 'done',
  progress: 1,
  sweepRatio: 0,
  settleBlend: 1,
  barRatio: 0,
  lampCheck: false,
  lampWaveIndex: -1,
  blinkConfirm: false,
  gearWaveIndex: -1,
  ecuCheckCount: 6,
  lightCheck: false,
}

const OFF_STATE: Omit<StartupState, 'triggerStartup'> = {
  active: false,
  phase: 'off',
  progress: 0,
  sweepRatio: 0,
  settleBlend: 0,
  barRatio: 0,
  lampCheck: false,
  lampWaveIndex: -1,
  blinkConfirm: false,
  gearWaveIndex: -1,
  ecuCheckCount: 0,
  lightCheck: false,
}

export function useStartupSequence(
  connected: boolean,
  ignitionState: number | undefined,
  engineRunning: boolean | undefined
): StartupState {
  const [state, setState] = useState<Omit<StartupState, 'triggerStartup'>>(IDLE_STATE)
  const rafRef = useRef<number | null>(null)
  const startRef = useRef<number>(0)
  const hasBootedRef = useRef(false)
  const prevIgnitionRef = useRef<number | undefined>(undefined)
  const prevEngineRef = useRef<boolean | undefined>(undefined)

  const cancelAnim = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [])

  const runSequence = useCallback(() => {
    cancelAnim()
    startRef.current = performance.now()

    const tick = (now: number) => {
      const elapsed = now - startRef.current
      const progress = clamp01(elapsed / TOTAL_MS)

      if (elapsed >= TOTAL_MS) {
        rafRef.current = null
        setState(IDLE_STATE)
        return
      }

      let phase: StartupPhase
      let sweepRatio = 0
      let settleBlend = 0
      let barRatio = 0
      let lampCheck = false
      let lampWaveIndex = -1
      let blinkConfirm = false
      let gearWaveIndex = -1
      let ecuCheckCount = 0
      let lightCheck = false

      if (elapsed < WAKE_END) {
        phase = 'wake'
        const t = clamp01(elapsed / WAKE_END)
        sweepRatio = 0
        barRatio = easeOutCubic(t) * 0.08
        ecuCheckCount = Math.floor(t * 2)
        lightCheck = t > 0.35
        lampCheck = t > 0.45
        lampWaveIndex = lampCheck ? Math.floor(((t - 0.45) / 0.55) * 4) : -1
      } else if (elapsed < SWEEP_UP_END) {
        phase = 'sweep-up'
        const t = clamp01((elapsed - WAKE_END) / (SWEEP_UP_END - WAKE_END))
        sweepRatio = easeInOutCubic(t)
        barRatio = 0.08 + easeOutCubic(t) * 0.92
        lampCheck = true
        lampWaveIndex = Math.min(13, 3 + Math.floor(t * 11))
        gearWaveIndex = Math.min(3, Math.floor(t * 4))
        ecuCheckCount = Math.min(6, 2 + Math.floor(t * 5))
        lightCheck = true
      } else if (elapsed < PEAK_END) {
        phase = 'peak'
        const t = clamp01((elapsed - SWEEP_UP_END) / (PEAK_END - SWEEP_UP_END))
        sweepRatio = 1
        barRatio = 1
        lampCheck = true
        lampWaveIndex = 13
        gearWaveIndex = 3
        ecuCheckCount = 6
        blinkConfirm = t < 0.72
        lightCheck = true
      } else if (elapsed < SWEEP_DOWN_END) {
        phase = 'sweep-down'
        const t = clamp01((elapsed - PEAK_END) / (SWEEP_DOWN_END - PEAK_END))
        const eased = easeOutQuart(t)
        sweepRatio = 1 - eased
        settleBlend = eased
        barRatio = 1 - eased
        lampCheck = t < 0.42
        lampWaveIndex = lampCheck ? 13 : -1
        ecuCheckCount = 6
        blinkConfirm = false
        lightCheck = t < 0.3
      } else {
        phase = 'ready'
        sweepRatio = 0
        settleBlend = 1
        barRatio = 0
        lampCheck = false
        lampWaveIndex = -1
        ecuCheckCount = 6
        blinkConfirm = false
        lightCheck = false
      }

      setState({
        active: true,
        phase,
        progress,
        sweepRatio,
        settleBlend,
        barRatio,
        lampCheck,
        lampWaveIndex,
        blinkConfirm,
        gearWaveIndex,
        ecuCheckCount,
        lightCheck,
      })

      rafRef.current = window.requestAnimationFrame(tick)
    }

    setState({
      active: true,
      phase: 'wake',
      progress: 0,
      sweepRatio: 0,
      settleBlend: 0,
      barRatio: 0,
      lampCheck: false,
      lampWaveIndex: -1,
      blinkConfirm: false,
      gearWaveIndex: -1,
      ecuCheckCount: 0,
      lightCheck: false,
    })

    rafRef.current = window.requestAnimationFrame(tick)
  }, [cancelAnim])

  useEffect(() => {
    if (!connected || ignitionState === undefined) {
      return
    }

    const prevIg = prevIgnitionRef.current
    const prevEng = prevEngineRef.current
    prevIgnitionRef.current = ignitionState
    prevEngineRef.current = engineRunning

    // First connection: run cinematic boot if ignition is on, else standby off
    if (!hasBootedRef.current) {
      hasBootedRef.current = true
      if (ignitionState === 0) {
        setState(OFF_STATE)
      } else {
        runSequence()
      }
      return
    }

    // Key removed / ignition turned OFF
    if (ignitionState === 0) {
      cancelAnim()
      setState(OFF_STATE)
      return
    }

    // Key inserted / ignition turned from OFF -> ACC / ON / CRANK
    if (prevIg === 0 && ignitionState > 0) {
      if (rafRef.current === null || performance.now() - startRef.current > 400) {
        runSequence()
      }
      return
    }

    // Engine cranked from OFF -> ON while already in ACC/ON
    if (prevEng === false && engineRunning === true) {
      if (rafRef.current === null || performance.now() - startRef.current > 400) {
        runSequence()
      }
    }
  }, [connected, ignitionState, engineRunning, runSequence, cancelAnim])

  useEffect(() => {
    return () => cancelAnim()
  }, [cancelAnim])

  return {
    ...state,
    triggerStartup: runSequence,
  }
}
