import React, { useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  DoorOpen,
  Gauge,
  Lamp,
  Pause,
  Play,
  Power,
  Radio,
  Repeat,
  RotateCcw,
  Send,
  ShieldCheck,
  Square,
  Terminal,
  Trash2,
  Zap,
} from 'lucide-react'
import { TelemetryPayload } from '../../types/telemetry'
import { AUTO_TEST_SPEEDS, AutoTestState } from '../../hooks/useAutoDriveTest'

interface Props {
  telemetry: TelemetryPayload
  autoTest: AutoTestState
  onViewCluster: () => void
  sendRawFrame: (payload: {
    can_id: string
    data_hex: string
    is_extended?: boolean
    is_fd?: boolean
    override_ecu?: boolean
  }) => Promise<unknown>
  sendSignalMessage: (payload: {
    message_name: string
    signals: Record<string, unknown>
    override_ecu?: boolean
    cyclic?: boolean
    period_ms?: number
  }) => Promise<unknown>
  addTxJob: (payload: {
    label: string
    can_id: string
    data_hex: string
    period_ms: number
    is_extended: boolean
    is_fd: boolean
    override_ecu: boolean
  }) => Promise<unknown>
  toggleTxJob: (jobId: string, enabled: boolean) => Promise<unknown>
  deleteTxJob: (jobId: string) => Promise<unknown>
  clearTxOverrides: () => Promise<unknown>
}

const RAW_PRESETS = [
  { label: 'Speed 120 km/h (0x100)', id: '0x100', data: 'E0 2E E0 2E E0 2E 00 00', ext: false },
  { label: 'Speed 210 km/h (0x100)', id: '0x100', data: '08 52 08 52 08 52 00 00', ext: false },
  { label: 'RPM 4500 (0x101)', id: '0x101', data: '50 46 80 80 00 0A 00 00', ext: false },
  { label: 'Left Turn + High Beam (0x106)', id: '0x106', data: '39 00 00 00 00 00 00 00', ext: false },
  { label: 'Hazard Flash (0x106)', id: '0x106', data: '24 00 00 00 00 00 00 00', ext: false },
  { label: 'Coolant 125°C Overheat (0x104)', id: '0x104', data: 'A5 B0 40 01 00 00 00 00', ext: false },
  { label: 'Low Battery 10.5V (0x108)', id: '0x108', data: '04 29 30 44 02 00 00 00', ext: false },
  { label: 'Ext 29-bit Speed 90 km/h', id: '0x18FEF100', data: '28 23 28 23 28 23 00 00', ext: true },
]

export const CanTransmitter: React.FC<Props> = ({
  telemetry,
  autoTest,
  onViewCluster,
  sendRawFrame,
  sendSignalMessage,
  addTxJob,
  toggleTxJob,
  deleteTxJob,
  clearTxOverrides,
}) => {
  const sig = telemetry.vehicle.signals
  const tx = telemetry.tx_studio

  const [overrideMode, setOverrideMode] = useState(true)
  const [rawLabel, setRawLabel] = useState('Custom Speed Frame')
  const [rawId, setRawId] = useState('0x100')
  const [rawData, setRawData] = useState('E0 2E E0 2E E0 2E 00 00')
  const [rawExt, setRawExt] = useState(false)
  const [rawFd, setRawFd] = useState(false)
  const [rawPeriod, setRawPeriod] = useState(50)
  const [rawOverride, setRawOverride] = useState(true)
  const [feedback, setFeedback] = useState<string | null>(null)

  const txSignal = async (message_name: string, signals: Record<string, unknown>, period_ms = 50) => {
    const res = (await sendSignalMessage({
      message_name,
      signals,
      override_ecu: overrideMode,
      cyclic: overrideMode,
      period_ms,
    })) as { ok?: boolean; frame?: { id_hex: string; data: string } } | null
    if (res?.frame) {
      setFeedback(`TX ${message_name} -> ${res.frame.id_hex} [${res.frame.data}]`)
    }
  }

  const handleSendOnce = async () => {
    const res = (await sendRawFrame({
      can_id: rawId,
      data_hex: rawData,
      is_extended: rawExt,
      is_fd: rawFd,
      override_ecu: rawOverride,
    })) as { ok?: boolean; frame?: { id_hex: string; dlc: number; data: string } } | null
    if (res?.frame) {
      setFeedback(`Sent once: ${res.frame.id_hex} [${res.frame.dlc}] ${res.frame.data}`)
    }
  }

  const handleAddCyclic = async () => {
    const res = (await addTxJob({
      label: rawLabel,
      can_id: rawId,
      data_hex: rawData,
      period_ms: rawPeriod,
      is_extended: rawExt,
      is_fd: rawFd,
      override_ecu: rawOverride,
    })) as { ok?: boolean; job?: { id_hex: string; period_ms: number } } | null
    if (res?.job) {
      setFeedback(`Started cyclic TX: ${res.job.id_hex} every ${res.job.period_ms} ms`)
    }
  }

  const activeOverrides = tx?.suppressed_messages ?? []
  const jobs = tx?.jobs ?? []
  const lastTx = tx?.last_tx

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Live TX Status Header */}
      <div className="quick-drive-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="meta-pill ok">
            <Radio size={12} />
            BUS: {telemetry.bus.transport.toUpperCase()}
          </span>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.76rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={overrideMode}
              onChange={(e) => setOverrideMode(e.target.checked)}
            />
            Hold &amp; Override ECU (keep transmitted value locked on cluster)
          </label>
          {activeOverrides.length > 0 && (
            <span className="badge badge-warn">
              Overriding: {activeOverrides.join(', ')}
            </span>
          )}
        </div>

        <button
          type="button"
          className="ctrl-btn danger"
          disabled={activeOverrides.length === 0}
          onClick={async () => {
            await clearTxOverrides()
            setFeedback('Released all manual overrides — virtual ECUs resumed.')
          }}
        >
          <RotateCcw size={13} /> Release All Overrides
        </button>
      </div>

      {/* Auto Mode: Full Car Running & All-Function Test Runner */}
      <section className={`cockpit-card auto-mode-card ${autoTest.running ? 'running' : ''} ${autoTest.completed ? 'completed' : ''}`}>
        <div className="auto-mode-header">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h2 className="card-title">
                <Gauge size={16} color="var(--accent)" />
                Auto Mode · Full Car Running Test
              </h2>
              <span
                className={`badge ${
                  autoTest.running
                    ? autoTest.paused
                      ? 'badge-warn'
                      : 'badge-ok'
                    : autoTest.completed
                      ? 'badge-ok'
                      : 'badge-info'
                }`}
              >
                {autoTest.running
                  ? autoTest.paused
                    ? 'PAUSED'
                    : `RUNNING · ${autoTest.phaseIndex + 1}/${autoTest.totalPhases}`
                  : autoTest.completed
                    ? 'ALL PASS'
                    : 'READY'}
              </span>
              <span className="font-mono-can" style={{ fontSize: '0.7rem', color: '#94a3b8' }}>
                {autoTest.elapsedS.toFixed(1)}s / {autoTest.totalS.toFixed(1)}s
                {autoTest.speedMult !== 1 && (
                  <span style={{ opacity: 0.7 }}>
                    {' '}(~{Math.round(autoTest.totalS / autoTest.speedMult)}s real @ {autoTest.speedMult}x)
                  </span>
                )}
              </span>
            </div>
            <span className="card-sub">{autoTest.phaseDetail}</span>
          </div>

          <div className="auto-mode-actions">
            {!autoTest.running ? (
              <button
                type="button"
                className="ctrl-btn success active"
                style={{ padding: '8px 16px' }}
                onClick={autoTest.start}
              >
                <Play size={14} /> {autoTest.completed ? 'Run Again' : 'Start Auto Mode'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className={`ctrl-btn ${autoTest.paused ? 'success active' : 'warn active'}`}
                  onClick={autoTest.paused ? autoTest.resume : autoTest.pause}
                >
                  {autoTest.paused ? <Play size={14} /> : <Pause size={14} />}
                  {autoTest.paused ? 'Resume' : 'Pause'}
                </button>
                <button
                  type="button"
                  className="ctrl-btn danger"
                  onClick={autoTest.stop}
                >
                  <Square size={13} /> Stop
                </button>
              </>
            )}

            <div className="auto-speed-group" role="group" aria-label="Auto mode playback speed">
              {AUTO_TEST_SPEEDS.map((spd) => (
                <button
                  key={spd}
                  type="button"
                  className={`ctrl-btn auto-speed-btn ${autoTest.speedMult === spd ? 'active' : ''}`}
                  title={`Run Auto Mode at ${spd}x speed (~${Math.round(autoTest.totalS / spd)}s total)`}
                  onClick={() => autoTest.setSpeedMult(spd)}
                >
                  {spd}x
                </button>
              ))}
            </div>

            <button
              type="button"
              className={`ctrl-btn ${autoTest.loop ? 'active' : ''}`}
              title="Repeat full driving cycle continuously"
              onClick={() => autoTest.setLoop(!autoTest.loop)}
            >
              <Repeat size={13} /> Loop
            </button>

            <button
              type="button"
              className="ctrl-btn"
              title="Jump to live Instrument Cluster while Auto Mode runs"
              onClick={onViewCluster}
            >
              <Gauge size={13} /> View Cluster
            </button>
          </div>
        </div>

        <div className="auto-progress-wrap">
          <div className="auto-progress-track">
            <div
              className="auto-progress-fill"
              style={{ width: `${autoTest.progressPct}%` }}
            />
          </div>
          <div className="auto-log-line">
            <span className="font-cluster" style={{ color: 'var(--accent)', fontWeight: 700, fontSize: '0.72rem' }}>
              {autoTest.phaseTitle}
            </span>
            <span className="font-mono-can" style={{ fontSize: '0.7rem', color: '#cbd5e1' }}>
              {autoTest.actionLog}
            </span>
          </div>
        </div>

        <div className="auto-check-grid">
          {autoTest.checklist.map((item, idx) => (
            <div key={item.id} className={`auto-check-item ${item.status}`}>
              <div className="auto-check-head">
                <span className="auto-check-idx font-mono-can">
                  {item.status === 'pass' ? <CheckCircle2 size={13} /> : String(idx + 1).padStart(2, '0')}
                </span>
                <span className="auto-check-label">{item.label}</span>
              </div>
              <span className="auto-check-id font-mono-can">{item.canIds}</span>
            </div>
          ))}
        </div>
      </section>

      {(feedback || lastTx) && (
        <div
          className="cockpit-card"
          style={{
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
            borderColor: 'rgba(34,211,238,0.35)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.76rem' }}>
            <Send size={14} color="var(--accent)" />
            <span className="font-mono-can" style={{ color: '#e2e8f0' }}>
              {feedback || `Last TX: ${lastTx?.id_hex} [${lastTx?.dlc}] ${lastTx?.data}`}
            </span>
          </div>
          {lastTx && (
            <span className="badge badge-tx">
              {lastTx.message_name} · DLC {lastTx.dlc}
            </span>
          )}
        </div>
      )}

      {/* Signal-Level Speed, RPM, Gauges & Switches Transmitter */}
      <div className="control-grid">
        <section className="cockpit-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="cockpit-card-header" style={{ marginBottom: 0 }}>
            <h2 className="card-title">Speed, RPM &amp; Analog Signal Sender</h2>
            <span className="badge badge-info">Auto-Encodes Hex</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem' }}>
              <span>Vehicle Speed (0x100 · ABS)</span>
              <strong className="font-cluster" style={{ color: 'var(--accent)' }}>
                {Math.round(sig.vehicle_speed)} km/h
              </strong>
            </div>
            <input
              type="range"
              min={0}
              max={240}
              value={Math.round(sig.vehicle_speed)}
              className="auto-slider"
              onChange={(e) => {
                const v = Number(e.target.value)
                txSignal('VehicleSpeed', { vehicle_speed: v, wheel_speed_fl: v, wheel_speed_fr: v }, 20)
              }}
            />
            <div style={{ display: 'flex', gap: 5 }}>
              {[0, 40, 80, 120, 180, 220].map((v) => (
                <button
                  key={v}
                  type="button"
                  className="ctrl-btn"
                  style={{ flex: 1, padding: '4px 0', fontSize: '0.68rem' }}
                  onClick={() =>
                    txSignal('VehicleSpeed', { vehicle_speed: v, wheel_speed_fl: v, wheel_speed_fr: v }, 20)
                  }
                >
                  {v}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem' }}>
              <span>Engine RPM (0x101 · ECM)</span>
              <strong className="font-cluster" style={{ color: sig.engine_rpm >= 6500 ? '#f87171' : 'var(--accent)' }}>
                {Math.round(sig.engine_rpm)} rpm
              </strong>
            </div>
            <input
              type="range"
              min={0}
              max={8000}
              step={50}
              value={Math.round(sig.engine_rpm)}
              className="auto-slider"
              onChange={(e) => txSignal('EngineRPM', { engine_rpm: Number(e.target.value) }, 20)}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem' }}>
              <span>Fuel Level (0x103 · ECM)</span>
              <strong className="font-cluster">{sig.fuel_level_pct.toFixed(1)}%</strong>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(sig.fuel_level_pct)}
              className="auto-slider"
              onChange={(e) => {
                const v = Number(e.target.value)
                txSignal('FuelLevel', { fuel_level_pct: v, low_fuel_warning: v <= 12 }, 200)
              }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem' }}>
              <span>Coolant Temp (0x104 · ECM)</span>
              <strong className="font-cluster" style={{ color: sig.coolant_temp_c >= 110 ? '#f87171' : '#38bdf8' }}>
                {Math.round(sig.coolant_temp_c)}°C
              </strong>
            </div>
            <input
              type="range"
              min={40}
              max={135}
              value={Math.round(sig.coolant_temp_c)}
              className="auto-slider"
              onChange={(e) => {
                const v = Number(e.target.value)
                txSignal('CoolantTemp', { coolant_temp_c: v, coolant_warning: v >= 110 }, 200)
              }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem' }}>
              <span>Battery Voltage (0x108 · BMS)</span>
              <strong className="font-cluster">{sig.battery_voltage_v.toFixed(2)} V</strong>
            </div>
            <input
              type="range"
              min={9.5}
              max={15.5}
              step={0.1}
              value={sig.battery_voltage_v}
              className="auto-slider"
              onChange={(e) => {
                const v = Number(e.target.value)
                txSignal('BatteryVoltage', { battery_voltage_v: v, low_voltage_warning: v < 11.8 }, 200)
              }}
            />
          </div>
        </section>

        {/* Switches Transmitter */}
        <section className="cockpit-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="cockpit-card-header" style={{ marginBottom: 0 }}>
            <h2 className="card-title">Switch &amp; Indicator CAN Sender</h2>
            <span className="badge badge-tx">0x102 · 0x105 · 0x106 · 0x107 · 0x109</span>
          </div>

          <div className="mini-stat-label">Gear Position (0x105 · TCM)</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
            {[
              { val: 0, label: 'P' },
              { val: 1, label: 'R' },
              { val: 2, label: 'N' },
              { val: 3, label: 'D' },
            ].map((g) => (
              <button
                key={g.label}
                type="button"
                className={`ctrl-btn ${sig.gear_position === g.val ? 'active' : ''}`}
                onClick={() => txSignal('GearPosition', { gear_position: g.val }, 50)}
              >
                {g.label}
              </button>
            ))}
          </div>

          <div className="mini-stat-label">Indicators &amp; Lights (0x106 · BCM)</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
            <button
              type="button"
              className={`ctrl-btn ${sig.left_indicator ? 'success active' : ''}`}
              onClick={() =>
                txSignal('Indicators', { left_indicator: !sig.left_indicator, right_indicator: false, blinker_phase: true }, 50)
              }
            >
              <ArrowLeft size={13} /> Left
            </button>
            <button
              type="button"
              className={`ctrl-btn ${sig.hazard_lights ? 'warn active' : ''}`}
              onClick={() =>
                txSignal('Indicators', { hazard_lights: !sig.hazard_lights, blinker_phase: true }, 50)
              }
            >
              <AlertTriangle size={13} /> Hazard
            </button>
            <button
              type="button"
              className={`ctrl-btn ${sig.right_indicator ? 'success active' : ''}`}
              onClick={() =>
                txSignal('Indicators', { right_indicator: !sig.right_indicator, left_indicator: false, blinker_phase: true }, 50)
              }
            >
              Right <ArrowRight size={13} />
            </button>
            <button
              type="button"
              className={`ctrl-btn ${sig.headlight_on ? 'active' : ''}`}
              onClick={() => txSignal('Indicators', { headlight_on: !sig.headlight_on }, 50)}
            >
              <Lamp size={13} /> Low Beam
            </button>
            <button
              type="button"
              className={`ctrl-btn ${sig.high_beam ? 'active' : ''}`}
              onClick={() => txSignal('Indicators', { high_beam: !sig.high_beam, headlight_on: true }, 50)}
            >
              <Zap size={13} /> High Beam
            </button>
            <button
              type="button"
              className={`ctrl-btn ${sig.engine_running ? 'success active' : 'danger'}`}
              onClick={() => txSignal('EngineStatus', { engine_running: !sig.engine_running }, 100)}
            >
              <Power size={13} /> Engine
            </button>
          </div>

          <div className="mini-stat-label">Brake &amp; Safety (0x107 · 0x109)</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
            <button
              type="button"
              className={`ctrl-btn ${sig.brake_active ? 'danger active' : ''}`}
              onClick={() =>
                txSignal('BrakeStatus', { brake_active: !sig.brake_active, brake_pedal_pct: sig.brake_active ? 0 : 80 }, 50)
              }
            >
              Brake Lamp
            </button>
            <button
              type="button"
              className={`ctrl-btn ${sig.parking_brake ? 'danger active' : ''}`}
              onClick={() => txSignal('BrakeStatus', { parking_brake: !sig.parking_brake }, 50)}
            >
              Park Brake
            </button>
            <button
              type="button"
              className={`ctrl-btn ${sig.seatbelt_warning ? 'danger active' : 'success active'}`}
              onClick={() =>
                txSignal('DoorStatus', {
                  seatbelt_fastened: !sig.seatbelt_fastened,
                  seatbelt_warning: sig.seatbelt_fastened,
                }, 100)
              }
            >
              <ShieldCheck size={13} /> Seatbelt
            </button>
          </div>

          <div className="mini-stat-label">Doors &amp; Trunk (0x109 · BCM)</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 5 }}>
            {[
              { key: 'door_fl', label: 'FL' },
              { key: 'door_fr', label: 'FR' },
              { key: 'door_rl', label: 'RL' },
              { key: 'door_rr', label: 'RR' },
              { key: 'trunk_open', label: 'TRK' },
            ].map((d) => {
              const open = Boolean(sig[d.key as keyof typeof sig])
              return (
                <button
                  key={d.key}
                  type="button"
                  className={`ctrl-btn ${open ? 'warn active' : ''}`}
                  style={{ padding: '6px 4px', fontSize: '0.68rem' }}
                  onClick={() => {
                    const next = !open
                    const doorState = {
                      door_fl: sig.door_fl,
                      door_fr: sig.door_fr,
                      door_rl: sig.door_rl,
                      door_rr: sig.door_rr,
                      trunk_open: sig.trunk_open,
                      [d.key]: next,
                    }
                    const nextAny = Object.values(doorState).some(Boolean)
                    txSignal('DoorStatus', { [d.key]: next, any_door_open: nextAny }, 100)
                  }}
                >
                  <DoorOpen size={12} /> {d.label}
                </button>
              )
            })}
          </div>
        </section>
      </div>

      {/* Raw CAN Frame Composer */}
      <section className="cockpit-card">
        <div className="cockpit-card-header">
          <div>
            <h2 className="card-title">
              <Send size={16} /> Raw CAN Frame Transmitter
            </h2>
            <p className="card-sub">
              Compose and transmit arbitrary Classical CAN (11/29-bit) or CAN FD hex frames once or cyclically.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
          {RAW_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              className="ctrl-btn"
              style={{ fontSize: '0.68rem', padding: '5px 9px' }}
              onClick={() => {
                setRawLabel(p.label)
                setRawId(p.id)
                setRawData(p.data)
                setRawExt(p.ext)
                setRawFd(false)
              }}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 12 }}>
          <div>
            <div className="mini-stat-label" style={{ marginBottom: 4 }}>Label</div>
            <input
              className="form-input"
              style={{ width: '100%' }}
              value={rawLabel}
              onChange={(e) => setRawLabel(e.target.value)}
            />
          </div>
          <div>
            <div className="mini-stat-label" style={{ marginBottom: 4 }}>CAN ID (Hex)</div>
            <input
              className="form-input font-mono-can"
              style={{ width: '100%' }}
              value={rawId}
              onChange={(e) => setRawId(e.target.value)}
              placeholder="0x100"
            />
          </div>
          <div style={{ gridColumn: 'span 2' }}>
            <div className="mini-stat-label" style={{ marginBottom: 4 }}>Data Bytes (Hex)</div>
            <input
              className="form-input font-mono-can"
              style={{ width: '100%' }}
              value={rawData}
              onChange={(e) => setRawData(e.target.value)}
              placeholder="E0 2E E0 2E E0 2E 00 00"
            />
          </div>
          <div>
            <div className="mini-stat-label" style={{ marginBottom: 4 }}>Cyclic Period (ms)</div>
            <input
              type="number"
              min={20}
              max={5000}
              step={10}
              className="form-input font-mono-can"
              style={{ width: '100%' }}
              value={rawPeriod}
              onChange={(e) => setRawPeriod(Number(e.target.value))}
            />
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', gap: 14, fontSize: '0.75rem', flexWrap: 'wrap' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
              <input type="checkbox" checked={rawExt} onChange={(e) => setRawExt(e.target.checked)} />
              Extended 29-bit (CAN 2.0B)
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
              <input type="checkbox" checked={rawFd} onChange={(e) => setRawFd(e.target.checked)} />
              CAN FD Frame
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
              <input type="checkbox" checked={rawOverride} onChange={(e) => setRawOverride(e.target.checked)} />
              Suppress Virtual ECU for this ID
            </label>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="ctrl-btn" onClick={handleSendOnce}>
              <Send size={13} /> Send Once
            </button>
            <button type="button" className="ctrl-btn active" onClick={handleAddCyclic}>
              <Play size={13} /> Start Cyclic TX
            </button>
          </div>
        </div>
      </section>

      {/* Active Cyclic Jobs */}
      <section className="cockpit-card">
        <div className="cockpit-card-header">
          <h2 className="card-title">Active Cyclic TX Jobs ({jobs.length})</h2>
        </div>
        <div className="data-table-wrap" style={{ maxHeight: 240 }}>
          <table className="can-table">
            <thead>
              <tr>
                <th>Label</th>
                <th>CAN ID</th>
                <th>DLC</th>
                <th>Data Bytes</th>
                <th>Period</th>
                <th>TX Count</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.job_id}>
                  <td style={{ fontWeight: 600 }}>{j.label}</td>
                  <td className="font-mono-can" style={{ color: 'var(--accent)' }}>{j.id_hex}</td>
                  <td className="font-mono-can">{j.dlc}</td>
                  <td className="font-mono-can">{j.data_hex}</td>
                  <td className="font-mono-can">{j.period_ms} ms</td>
                  <td className="font-mono-can">{j.tx_count.toLocaleString()}</td>
                  <td>
                    <span className={`badge ${j.enabled ? 'badge-ok' : 'badge-warn'}`}>
                      {j.enabled ? 'RUNNING' : 'PAUSED'}
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="ctrl-btn"
                        style={{ padding: '3px 8px', fontSize: '0.68rem' }}
                        onClick={() => toggleTxJob(j.job_id, !j.enabled)}
                      >
                        {j.enabled ? <Pause size={11} /> : <Play size={11} />}
                      </button>
                      <button
                        type="button"
                        className="ctrl-btn danger"
                        style={{ padding: '3px 8px', fontSize: '0.68rem' }}
                        onClick={() => deleteTxJob(j.job_id)}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {jobs.length === 0 && (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: 18, color: '#64748b' }}>
                    Move any slider/switch above or click "Start Cyclic TX" to create a periodic CAN transmitter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* CLI Reference */}
      <section className="cockpit-card">
        <div className="cockpit-card-header">
          <h2 className="card-title">
            <Terminal size={16} /> Send CAN Data from Ubuntu Terminal (`vcan0`)
          </h2>
        </div>
        <pre
          className="font-mono-can"
          style={{
            background: 'rgba(2,5,10,0.85)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 10,
            padding: 12,
            fontSize: '0.73rem',
            color: '#cbd5e1',
            overflowX: 'auto',
            lineHeight: 1.6,
          }}
        >{`# Install can-utils (one time)
sudo apt-get install -y can-utils

# Watch all live CAN frames on vcan0
candump vcan0

# Send 120.00 km/h on VehicleSpeed (0x100 = 12000 = 0x2EE0 little-endian)
cansend vcan0 100#E02EE02EE02E0000

# Send Hazard + Blinker ON on Indicators (0x106)
cansend vcan0 106#2400000000000000

# Or send via HTTP API (works on both Internal Bus & vcan0)
curl -X POST http://localhost:8080/api/tx/signal -H "Content-Type: application/json" \\
  -d '{"message_name":"VehicleSpeed","signals":{"vehicle_speed":165},"override_ecu":true,"cyclic":true}'`}</pre>
      </section>
    </div>
  )
}
