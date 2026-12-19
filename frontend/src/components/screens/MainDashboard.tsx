import React from 'react'
import { AlertTriangle, Battery, Flame, Fuel, Radio, ShieldCheck } from 'lucide-react'
import { TelemetryPayload } from '../../types/telemetry'
import { ClusterMapConfig } from '../../types/map'
import { StartupState } from '../../hooks/useStartupSequence'
import { useCenterMapInterrupt } from '../../hooks/useCenterMapInterrupt'
import { SpeedometerGauge } from '../SpeedometerGauge'
import { TachometerGauge } from '../TachometerGauge'
import { TellTaleStrip } from '../TellTaleStrip'
import { StartupOverlay } from '../StartupOverlay'
import { CenterMapView } from '../CenterMapView'

interface Props {
  telemetry: TelemetryPayload
  sendControls: (payload: Record<string, unknown>) => void
  startup: StartupState
  mapConfig: ClusterMapConfig
}

const GEARS = [
  { val: 0, label: 'P' },
  { val: 1, label: 'R' },
  { val: 2, label: 'N' },
  { val: 3, label: 'D' },
]

export const MainDashboard: React.FC<Props> = ({ telemetry, sendControls, startup, mapConfig }) => {
  const { signals, timeouts, has_timeout } = telemetry.vehicle
  const controls = telemetry.controls
  const isTimedOut = (name: string) => timeouts.includes(name)

  const mapInterrupt = useCenterMapInterrupt(mapConfig.enabled, signals, has_timeout)
  const showCenterMap = mapConfig.enabled && !mapInterrupt.showingVehicle && !startup.active && controls.ignition_state !== 0

  const speedTimedOut = isTimedOut('VehicleSpeed')
  const rpmTimedOut = isTimedOut('EngineRPM')
  const fuelTimedOut = isTimedOut('FuelLevel')
  const tempTimedOut = isTimedOut('CoolantTemp')
  const battTimedOut = isTimedOut('BatteryVoltage')
  const odoTimedOut = isTimedOut('OdometerTrip')
  const gearTimedOut = isTimedOut('GearPosition')

  const keyOff = controls.ignition_state === 0 && !startup.active
  const isSweepingUp = startup.phase === 'wake' || startup.phase === 'sweep-up' || startup.phase === 'peak'
  const isSettling = startup.phase === 'sweep-down'

  const fuelPct = fuelTimedOut ? 0 : Math.max(0, Math.min(100, signals.fuel_level_pct))
  const coolantPct = tempTimedOut ? 0 : Math.max(0, Math.min(100, ((signals.coolant_temp_c - 40) / 90) * 100))

  const liveRpmRatio = rpmTimedOut ? 0 : Math.max(0, Math.min(1, signals.engine_rpm / 8000))
  const liveSpeedRatio = speedTimedOut ? 0 : Math.max(0, Math.min(1, signals.vehicle_speed / 240))

  const rpmSweep = isSweepingUp
    ? startup.sweepRatio
    : isSettling
      ? 1 + (liveRpmRatio - 1) * startup.settleBlend
      : undefined
  const speedSweep = isSweepingUp
    ? startup.sweepRatio
    : isSettling
      ? 1 + (liveSpeedRatio - 1) * startup.settleBlend
      : undefined

  const displayFuelPct = isSweepingUp
    ? startup.barRatio * 100
    : isSettling
      ? 100 + (fuelPct - 100) * startup.settleBlend
      : keyOff
        ? 0
        : fuelPct
  const displayCoolantPct = isSweepingUp
    ? startup.barRatio * 100
    : isSettling
      ? 100 + (coolantPct - 100) * startup.settleBlend
      : keyOff
        ? 0
        : coolantPct

  const fuelColor = signals.low_fuel_warning ? '#f59e0b' : 'var(--accent)'
  const coolantColor =
    signals.coolant_warning || signals.overheat_warning
      ? '#ef4444'
      : signals.coolant_temp_c > 100
        ? '#f59e0b'
        : '#38bdf8'

  const healthColor =
    telemetry.diagnostics.health_score >= 85
      ? 'ok'
      : telemetry.diagnostics.health_score >= 60
        ? 'warn'
        : 'danger'

  const stageClass = [
    'cluster-stage',
    keyOff ? 'boot-off' : '',
    !keyOff && !signals.engine_running && !startup.active ? 'engine-off' : '',
    startup.active ? `boot-${startup.phase}` : '',
  ]
    .filter(Boolean)
    .join(' ')

  const leftBlink = startup.blinkConfirm || ((signals.left_indicator || signals.hazard_lights) && signals.blinker_phase)
  const rightBlink = startup.blinkConfirm || ((signals.right_indicator || signals.hazard_lights) && signals.blinker_phase)
  const showHeadlightCheck = startup.lightCheck || signals.headlight_on
  const showBrakeCheck = startup.phase === 'peak' || signals.brake_active

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, flex: 1 }}>
      <section className={stageClass}>
        <StartupOverlay startup={startup} keyOff={keyOff} />

        {has_timeout && !keyOff && (
          <div className="cluster-timeout-banner">
            <Radio size={15} />
            <span>
              CAN COMMUNICATION TIMEOUT: {timeouts.slice(0, 4).join(', ')}
              {timeouts.length > 4 ? ` (+${timeouts.length - 4} more)` : ''}
            </span>
          </div>
        )}

        <TellTaleStrip
          signals={signals}
          hasTimeout={has_timeout && !keyOff}
          lampCheck={startup.lampCheck}
          lampWaveIndex={startup.lampWaveIndex}
        />

        <div className="cluster-main-grid">
          {/* Left: Tachometer */}
          <TachometerGauge
            rpm={signals.engine_rpm}
            engineLoad={signals.engine_load}
            torqueNm={signals.torque_nm}
            timedOut={rpmTimedOut && !keyOff}
            engineRunning={signals.engine_running}
            leftIndicator={leftBlink}
            sweepOverride={rpmSweep}
            peakFlash={startup.phase === 'peak'}
          />

          {/* Center: PRND + Vehicle Status Silhouette + Live Metrics (or Google Map when enabled) */}
          <div className={`cluster-center-card ${showCenterMap ? 'map-mode' : ''}`}>
            {mapConfig.enabled && (
              <CenterMapView
                query={mapConfig.query}
                visible={showCenterMap}
                gearLabel={
                  signals.gear_position === 3
                    ? `D${signals.drive_gear}`
                    : (GEARS[signals.gear_position]?.label ?? 'P')
                }
                steeringAngleDeg={signals.steering_angle_deg}
                speedKmh={signals.vehicle_speed}
                timedOut={gearTimedOut}
              />
            )}

            <div className={`center-normal-layer ${showCenterMap ? 'hidden' : 'visible'}`}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
              <div className="prnd-strip">
                {GEARS.map((g) => {
                  const isWave = startup.gearWaveIndex === g.val
                  const isActive = startup.gearWaveIndex >= 0 ? isWave : !gearTimedOut && !keyOff && signals.gear_position === g.val
                  return (
                    <span
                      key={g.label}
                      className={`prnd-item ${
                        isActive ? (g.label === 'R' ? 'active-r' : 'active') : ''
                      }`}
                    >
                      {g.label}
                    </span>
                  )
                })}
              </div>
              <span className="drive-gear-pill">
                {gearTimedOut
                  ? 'TCM TIMEOUT'
                  : signals.gear_position === 3
                    ? `AUTO D${signals.drive_gear} · ${signals.trans_status_label}`
                    : `${signals.cluster_mode_label} · ${signals.trans_status_label}`}
              </span>
            </div>

            {/* Top-down vehicle wireframe highlighting open doors, lights, & turn signals */}
            <svg viewBox="0 0 120 150" className="center-vehicle-svg" aria-label="Vehicle status diagram">
              {/* Headlight cones */}
              {showHeadlightCheck && (
                <>
                  <polygon
                    points="30,20 16,0 44,0"
                    fill={signals.high_beam || startup.phase === 'peak' ? 'rgba(56,189,248,0.45)' : 'rgba(226,232,240,0.22)'}
                  />
                  <polygon
                    points="90,20 76,0 104,0"
                    fill={signals.high_beam || startup.phase === 'peak' ? 'rgba(56,189,248,0.45)' : 'rgba(226,232,240,0.22)'}
                  />
                </>
              )}
              {/* Car body shell */}
              <rect
                x="28"
                y="22"
                width="64"
                height="108"
                rx="20"
                fill="rgba(15, 23, 42, 0.9)"
                stroke={signals.any_door_open ? '#f59e0b' : 'rgba(148,163,184,0.42)'}
                strokeWidth="2"
              />
              {/* Windshield & cabin */}
              <path
                d="M36 48 Q60 38 84 48 L82 98 Q60 106 38 98 Z"
                fill="rgba(30,41,59,0.75)"
                stroke="rgba(148,163,184,0.25)"
                strokeWidth="1.2"
              />
              {/* Roof */}
              <rect x="42" y="56" width="36" height="34" rx="7" fill="rgba(7,12,22,0.8)" stroke="rgba(148,163,184,0.18)" />
              {/* Doors */}
              {signals.door_fl && (
                <line x1="28" y1="54" x2="10" y2="70" stroke="#f59e0b" strokeWidth="4" strokeLinecap="round" />
              )}
              {signals.door_fr && (
                <line x1="92" y1="54" x2="110" y2="70" stroke="#f59e0b" strokeWidth="4" strokeLinecap="round" />
              )}
              {signals.door_rl && (
                <line x1="28" y1="80" x2="10" y2="96" stroke="#f59e0b" strokeWidth="4" strokeLinecap="round" />
              )}
              {signals.door_rr && (
                <line x1="92" y1="80" x2="110" y2="96" stroke="#f59e0b" strokeWidth="4" strokeLinecap="round" />
              )}
              {signals.trunk_open && (
                <line x1="40" y1="130" x2="80" y2="140" stroke="#f59e0b" strokeWidth="4" strokeLinecap="round" />
              )}
              {/* Brake lights */}
              <rect
                x="34"
                y="126"
                width="16"
                height="4"
                rx="2"
                fill={showBrakeCheck ? '#ef4444' : 'rgba(127,29,29,0.4)'}
              />
              <rect
                x="70"
                y="126"
                width="16"
                height="4"
                rx="2"
                fill={showBrakeCheck ? '#ef4444' : 'rgba(127,29,29,0.4)'}
              />
              {/* Blinkers */}
              {leftBlink && (
                <path
                  d="M20 31 L27 25 L27 28.5 L33 28.5 L33 33.5 L27 33.5 L27 37 Z"
                  fill="#00ff88"
                  stroke="#00ff88"
                  strokeWidth="0.6"
                  strokeLinejoin="round"
                  style={{ filter: 'drop-shadow(0 0 6px rgba(0,255,136,0.9))' }}
                />
              )}
              {rightBlink && (
                <path
                  d="M100 31 L93 25 L93 28.5 L87 28.5 L87 33.5 L93 33.5 L93 37 Z"
                  fill="#00ff88"
                  stroke="#00ff88"
                  strokeWidth="0.6"
                  strokeLinejoin="round"
                  style={{ filter: 'drop-shadow(0 0 6px rgba(0,255,136,0.9))' }}
                />
              )}
              {/* Engine status label inside roof */}
              <text
                x="60"
                y="75"
                textAnchor="middle"
                dominantBaseline="central"
                fontSize="8.5"
                fontWeight="700"
                className="font-cluster"
                fill={signals.engine_running ? '#34d399' : '#94a3b8'}
              >
                {signals.ignition_state === 3
                  ? 'CRANK'
                  : signals.engine_running
                    ? 'ENG ON'
                    : 'ENG OFF'}
              </text>
            </svg>

            {mapConfig.enabled && mapInterrupt.showingVehicle && !startup.active && (
              <div className="center-map-return-bar" aria-live="polite">
                <div className="center-map-return-text font-cluster">
                  <span>{mapInterrupt.reason}</span>
                  <span>MAP IN {mapInterrupt.remainingSec}S</span>
                </div>
                <div className="center-map-return-track">
                  <div
                    className="center-map-return-fill"
                    style={{ width: `${mapInterrupt.remainingPct}%` }}
                  />
                </div>
              </div>
            )}

            <div className="center-stats-grid">
              <div className="mini-stat">
                <span className="mini-stat-label">
                  <Battery size={10} style={{ marginRight: 3, verticalAlign: 'middle' }} />
                  Battery
                </span>
                <span
                  className={`mini-stat-val ${
                    battTimedOut ? 'danger' : signals.low_voltage_warning ? 'danger' : 'ok'
                  }`}
                >
                  {battTimedOut ? '--.- V' : `${signals.battery_voltage_v.toFixed(1)} V`}
                </span>
              </div>
              <div className="mini-stat">
                <span className="mini-stat-label">
                  <ShieldCheck size={10} style={{ marginRight: 3, verticalAlign: 'middle' }} />
                  Health
                </span>
                <span className={`mini-stat-val ${healthColor}`}>
                  {telemetry.diagnostics.health_score}%
                </span>
              </div>
              <div className="mini-stat">
                <span className="mini-stat-label">Avg Cons.</span>
                <span className="mini-stat-val">
                  {fuelTimedOut ? '--.-' : `${signals.avg_consumption_l100km.toFixed(1)}`} L
                </span>
              </div>
              <div className="mini-stat">
                <span className="mini-stat-label">Est. Range</span>
                <span className="mini-stat-val">
                  {fuelTimedOut ? '---' : `${Math.round(signals.range_km)}`} km
                </span>
              </div>
            </div>
            </div>
          </div>

          {/* Right: Speedometer */}
          <SpeedometerGauge
            speedKmh={signals.vehicle_speed}
            speedWarning={signals.speed_warning}
            speedLimitKmh={controls.speed_limit_warning_kmh}
            timedOut={speedTimedOut && !keyOff}
            engineRunning={signals.engine_running}
            rightIndicator={rightBlink}
            sweepOverride={speedSweep}
            peakFlash={startup.phase === 'peak'}
          />
        </div>

        {/* Drive Mode Switcher above the Fuel / Odometer / Coolant bar */}
        <div className="cluster-mode-dock" role="group" aria-label="Drive mode selector">
          <button
            type="button"
            className={`mode-pill-btn comfort ${controls.cluster_mode === 0 ? 'active' : ''}`}
            onClick={() => sendControls({ cluster_mode: 'COMFORT' })}
          >
            Comfort
          </button>
          <button
            type="button"
            className={`mode-pill-btn sport ${controls.cluster_mode === 1 ? 'active' : ''}`}
            onClick={() => sendControls({ cluster_mode: 'SPORT' })}
          >
            Sport
          </button>
          <button
            type="button"
            className={`mode-pill-btn eco ${controls.cluster_mode === 2 ? 'active' : ''}`}
            onClick={() => sendControls({ cluster_mode: 'ECO' })}
          >
            Eco
          </button>
        </div>

        {/* Bottom Auxiliary Bar: Fuel Gauge, Odometer/Trips, Coolant Gauge */}
        <div className="cluster-bottom-strip">
          <div className="bar-gauge">
            <div className="bar-gauge-head">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Fuel size={14} color={fuelColor} />
                FUEL
                {signals.low_fuel_warning && (
                  <AlertTriangle size={12} color="#f59e0b" />
                )}
              </span>
              <span className="font-cluster" style={{ color: fuelColor, fontWeight: 700 }}>
                {fuelTimedOut ? '--%' : `${signals.fuel_level_pct.toFixed(1)}%`}
              </span>
            </div>
            <div className="bar-track">
              <div
                className="bar-fill"
                style={{
                  width: `${displayFuelPct}%`,
                  background: fuelColor,
                  transition: startup.active ? 'none' : undefined,
                }}
              />
            </div>
          </div>

          <div className="odo-cluster">
            <div className="odo-item">
              <span className="odo-label">Odometer</span>
              <span className="odo-val">
                {odoTimedOut ? '------' : `${signals.odometer_km.toFixed(1)}`} km
              </span>
            </div>
            <div className="odo-item">
              <span className="odo-label">Trip A</span>
              <span className="odo-val">
                {odoTimedOut ? '---' : `${signals.trip_a_km.toFixed(1)}`} km
              </span>
            </div>
            <div className="odo-item">
              <span className="odo-label">Trip B</span>
              <span className="odo-val">
                {odoTimedOut ? '---' : `${signals.trip_b_km.toFixed(1)}`} km
              </span>
            </div>
            <div className="odo-item">
              <span className="odo-label">Bus Load</span>
              <span className="odo-val">{telemetry.bus.bus_load_pct.toFixed(1)}%</span>
            </div>
          </div>

          <div className="bar-gauge">
            <div className="bar-gauge-head">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Flame size={14} color={coolantColor} />
                COOLANT
              </span>
              <span className="font-cluster" style={{ color: coolantColor, fontWeight: 700 }}>
                {tempTimedOut ? '--°C' : `${Math.round(signals.coolant_temp_c)}°C`}
              </span>
            </div>
            <div className="bar-track">
              <div
                className="bar-fill"
                style={{
                  width: `${displayCoolantPct}%`,
                  background: coolantColor,
                  transition: startup.active ? 'none' : undefined,
                }}
              />
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
