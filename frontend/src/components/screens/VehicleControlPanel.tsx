import React, { useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Compass,
  DoorOpen,
  Fuel,
  Lamp,
  MapPin,
  Palette,
  Power,
  RotateCcw,
  ShieldCheck,
  Zap,
} from 'lucide-react'
import { TelemetryPayload } from '../../types/telemetry'
import { DASHBOARD_THEMES, DashboardThemeId } from '../../types/theme'
import { ClusterMapConfig, MAP_PRESETS } from '../../types/map'
import { PedalControl } from '../PedalControl'

interface Props {
  telemetry: TelemetryPayload
  sendControls: (payload: Record<string, unknown>) => void
  theme: DashboardThemeId
  onSelectTheme: (theme: DashboardThemeId) => void
  mapConfig: ClusterMapConfig
  onUpdateMapConfig: (cfg: ClusterMapConfig) => void
}

const GEARS = [
  { val: 0, label: 'P', desc: 'Park' },
  { val: 1, label: 'R', desc: 'Reverse' },
  { val: 2, label: 'N', desc: 'Neutral' },
  { val: 3, label: 'D', desc: 'Drive' },
]

const IGNITION_STATES = [
  { val: 0, label: 'OFF' },
  { val: 1, label: 'ACC' },
  { val: 2, label: 'ON' },
  { val: 3, label: 'CRANK' },
]

export const VehicleControlPanel: React.FC<Props> = ({
  telemetry,
  sendControls,
  theme,
  onSelectTheme,
  mapConfig,
  onUpdateMapConfig,
}) => {
  const c = telemetry.controls
  const sig = telemetry.vehicle.signals
  const [mapDraft, setMapDraft] = useState(mapConfig.query)
  const [gpsStatus, setGpsStatus] = useState<string | null>(null)

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setGpsStatus('GPS unavailable in this browser')
      return
    }
    setGpsStatus('Locating...')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coord = `${pos.coords.latitude.toFixed(5)},${pos.coords.longitude.toFixed(5)}`
        setMapDraft(coord)
        onUpdateMapConfig({ enabled: true, query: coord })
        setGpsStatus('GPS location locked')
      },
      () => {
        setGpsStatus('Location permission denied — type any city/address')
      },
      { timeout: 6000 }
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="control-grid">
        {/* Engine Start/Stop & Ignition */}
        <section className="cockpit-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="cockpit-card-header" style={{ marginBottom: 0 }}>
            <h2 className="card-title">Ignition & Powertrain</h2>
            <span className={`badge ${sig.engine_running ? 'badge-ok' : 'badge-warn'}`}>
              {sig.engine_running ? 'RUNNING' : 'STOPPED'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-around', gap: 12, padding: '8px 0' }}>
            <button
              type="button"
              className={`start-stop-btn ${c.engine_running ? 'running' : ''}`}
              onClick={() => sendControls({ engine_running: !c.engine_running })}
            >
              <Power size={22} color={c.engine_running ? '#34d399' : '#94a3b8'} />
              <span>{c.engine_running ? 'STOP' : 'START'}</span>
              <span style={{ fontSize: '0.58rem', color: '#94a3b8' }}>ENGINE</span>
            </button>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span className="mini-stat-label">Ignition Switch</span>
              <div style={{ display: 'flex', gap: 5 }}>
                {IGNITION_STATES.map((ig) => (
                  <button
                    key={ig.label}
                    type="button"
                    className={`ctrl-btn ${c.ignition_state === ig.val ? 'active' : ''}`}
                    style={{ padding: '6px 9px', fontSize: '0.7rem' }}
                    onClick={() => sendControls({ ignition_state: ig.val })}
                  >
                    {ig.label}
                  </button>
                ))}
              </div>
              <span className="mini-stat-label" style={{ marginTop: 4 }}>Drive Mode</span>
              <div style={{ display: 'flex', gap: 5 }}>
                <button
                  type="button"
                  className={`ctrl-btn ${c.cluster_mode === 0 ? 'active' : ''}`}
                  onClick={() => sendControls({ cluster_mode: 'COMFORT' })}
                >
                  Comfort
                </button>
                <button
                  type="button"
                  className={`ctrl-btn ${c.cluster_mode === 1 ? 'warn active' : ''}`}
                  onClick={() => sendControls({ cluster_mode: 'SPORT' })}
                >
                  Sport
                </button>
                <button
                  type="button"
                  className={`ctrl-btn ${c.cluster_mode === 2 ? 'success active' : ''}`}
                  onClick={() => sendControls({ cluster_mode: 'ECO' })}
                >
                  Eco
                </button>
              </div>
            </div>
          </div>

          <div className="mini-stat-label">PRND Gear Selector</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
            {GEARS.map((g) => (
              <button
                key={g.label}
                type="button"
                className={`ctrl-btn ${c.gear_position === g.val ? 'active' : ''}`}
                style={{ flexDirection: 'column', padding: '10px 6px' }}
                onClick={() => sendControls({ gear_position: g.val, parking_brake: g.val === 0 })}
              >
                <span className="font-cluster" style={{ fontSize: '1.2rem' }}>
                  {g.label}
                </span>
                <span style={{ fontSize: '0.6rem', opacity: 0.75 }}>{g.desc}</span>
              </button>
            ))}
          </div>
        </section>

        {/* Pedals & Steering Wheel */}
        <section className="cockpit-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="cockpit-card-header" style={{ marginBottom: 0 }}>
            <h2 className="card-title">Driving Inputs</h2>
            <span className="font-mono-can" style={{ fontSize: '0.74rem', color: 'var(--accent)' }}>
              {Math.round(sig.vehicle_speed)} km/h · {Math.round(sig.engine_rpm)} rpm
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <PedalControl
              id="ctrl-gas"
              kind="throttle"
              label="Accelerator Pedal"
              value={c.accelerator_pct}
              onChange={(v) => sendControls({ accelerator_pct: v })}
            />
            <div style={{ display: 'flex', gap: 6 }}>
              {[0, 25, 50, 75, 100].map((v) => (
                <button
                  key={v}
                  type="button"
                  className={`ctrl-btn ${Math.round(c.accelerator_pct) === v ? 'active' : ''}`}
                  style={{ flex: 1, padding: '4px 0', fontSize: '0.68rem' }}
                  onClick={() => sendControls({ accelerator_pct: v })}
                >
                  {v}%
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <PedalControl
              id="ctrl-brk"
              kind="brake"
              label="Brake Pedal"
              value={c.brake_pct}
              onChange={(v) => sendControls({ brake_pct: v })}
            />
            <div style={{ display: 'flex', gap: 6 }}>
              {[0, 25, 50, 75, 100].map((v) => (
                <button
                  key={v}
                  type="button"
                  className={`ctrl-btn ${Math.round(c.brake_pct) === v ? 'danger active' : 'danger'}`}
                  style={{ flex: 1, padding: '4px 0', fontSize: '0.68rem' }}
                  onClick={() => sendControls({ brake_pct: v })}
                >
                  {v}%
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <svg
              viewBox="0 0 120 120"
              style={{
                width: 96,
                height: 96,
                flexShrink: 0,
                transform: `rotate(${c.steering_angle_deg / 3}deg)`,
                transition: 'transform 0.12s ease-out',
              }}
              aria-label="Steering wheel indicator"
            >
              <circle cx="60" cy="60" r="48" fill="none" stroke="#94a3b8" strokeWidth="9" />
              <line x1="12" y1="60" x2="108" y2="60" stroke="#475569" strokeWidth="8" />
              <line x1="60" y1="60" x2="60" y2="108" stroke="#475569" strokeWidth="9" />
              <circle cx="60" cy="60" r="14" fill="#0f172a" stroke="var(--accent)" strokeWidth="2.5" />
              <rect x="57" y="7" width="6" height="10" rx="2" fill="var(--accent)" />
            </svg>

            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem' }}>
                <span>Steering Wheel</span>
                <span className="font-cluster">{Math.round(c.steering_angle_deg)}°</span>
              </div>
              <input
                type="range"
                min={-540}
                max={540}
                value={c.steering_angle_deg}
                className="auto-slider"
                onChange={(e) => sendControls({ steering_angle_deg: Number(e.target.value) })}
              />
              <button
                type="button"
                className="ctrl-btn"
                style={{ alignSelf: 'flex-start', padding: '4px 10px', fontSize: '0.7rem' }}
                onClick={() => sendControls({ steering_angle_deg: 0 })}
              >
                Center Wheel
              </button>
            </div>
          </div>
        </section>

        {/* Exterior Lighting & Safety */}
        <section className="cockpit-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 className="card-title">Lighting & Body Controls</h2>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
            <button
              type="button"
              className={`ctrl-btn ${c.left_indicator ? 'success active' : ''}`}
              onClick={() => sendControls({ left_indicator: !c.left_indicator })}
            >
              <ArrowLeft size={14} /> Left
            </button>
            <button
              type="button"
              className={`ctrl-btn ${c.hazard_lights ? 'warn active' : ''}`}
              onClick={() => sendControls({ hazard_lights: !c.hazard_lights })}
            >
              <AlertTriangle size={14} /> Hazard
            </button>
            <button
              type="button"
              className={`ctrl-btn ${c.right_indicator ? 'success active' : ''}`}
              onClick={() => sendControls({ right_indicator: !c.right_indicator })}
            >
              Right <ArrowRight size={14} />
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
            <button
              type="button"
              className={`ctrl-btn ${c.headlight_on ? 'active' : ''}`}
              onClick={() => sendControls({ headlight_on: !c.headlight_on })}
            >
              <Lamp size={14} /> Headlights {c.headlight_on ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              className={`ctrl-btn ${c.high_beam ? 'active' : ''}`}
              onClick={() => sendControls({ high_beam: !c.high_beam })}
            >
              <Zap size={14} /> High Beam {c.high_beam ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              className={`ctrl-btn ${c.parking_brake ? 'danger active' : ''}`}
              onClick={() => sendControls({ parking_brake: !c.parking_brake })}
            >
              Parking Brake {c.parking_brake ? 'SET' : 'OFF'}
            </button>
            <button
              type="button"
              className={`ctrl-btn ${c.seatbelt_fastened ? 'success active' : 'danger'}`}
              onClick={() => sendControls({ seatbelt_fastened: !c.seatbelt_fastened })}
            >
              <ShieldCheck size={14} /> Belt {c.seatbelt_fastened ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="mini-stat-label" style={{ marginTop: 4 }}>Doors & Trunk</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
            {[
              { key: 'door_fl', label: 'Front L' },
              { key: 'door_fr', label: 'Front R' },
              { key: 'door_rl', label: 'Rear L' },
              { key: 'door_rr', label: 'Rear R' },
              { key: 'trunk_open', label: 'Trunk' },
            ].map((d) => {
              const isOpen = Boolean(c[d.key as keyof typeof c])
              return (
                <button
                  key={d.key}
                  type="button"
                  className={`ctrl-btn ${isOpen ? 'warn active' : ''}`}
                  onClick={() => sendControls({ [d.key]: !isOpen })}
                >
                  <DoorOpen size={13} />
                  {d.label}
                </button>
              )
            })}
          </div>
        </section>

        {/* Environment & Trip Utilities */}
        <section className="cockpit-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 className="card-title">Environment & Trip Utilities</h2>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem' }}>
              <span>Speed Warning Threshold</span>
              <span className="font-cluster">{Math.round(c.speed_limit_warning_kmh)} km/h</span>
            </div>
            <input
              type="range"
              min={40}
              max={240}
              step={5}
              value={c.speed_limit_warning_kmh}
              className="auto-slider"
              onChange={(e) => sendControls({ speed_limit_warning_kmh: Number(e.target.value) })}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem' }}>
              <span>Outside Ambient Temperature</span>
              <span className="font-cluster">{Math.round(c.outside_temp_c)}°C</span>
            </div>
            <input
              type="range"
              min={-25}
              max={50}
              value={c.outside_temp_c}
              className="auto-slider"
              onChange={(e) => sendControls({ outside_temp_c: Number(e.target.value) })}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginTop: 4 }}>
            <button type="button" className="ctrl-btn" onClick={() => sendControls({ reset_trip_a: true })}>
              <RotateCcw size={13} /> Reset Trip A
            </button>
            <button type="button" className="ctrl-btn" onClick={() => sendControls({ reset_trip_b: true })}>
              <RotateCcw size={13} /> Reset Trip B
            </button>
            <button type="button" className="ctrl-btn success active" onClick={() => sendControls({ refuel: true })}>
              <Fuel size={13} /> Refuel 100%
            </button>
          </div>
        </section>

        {/* Dashboard Color Combination Selector */}
        <section className="cockpit-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="cockpit-card-header" style={{ marginBottom: 0 }}>
            <h2 className="card-title">
              <Palette size={15} color="var(--accent)" />
              Dashboard Color Theme
            </h2>
            <span className="badge badge-info">
              {DASHBOARD_THEMES.find((t) => t.id === theme)?.name ?? 'Primary'}
            </span>
          </div>

          <div className="theme-picker-grid" role="radiogroup" aria-label="Dashboard color combination">
            {DASHBOARD_THEMES.map((opt) => {
              const selected = theme === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`theme-option-card ${selected ? 'active' : ''}`}
                  onClick={() => onSelectTheme(opt.id)}
                >
                  <div className="theme-swatches" aria-hidden="true">
                    {opt.swatches.map((hex, i) => (
                      <span
                        key={`${opt.id}-${i}`}
                        className="theme-swatch-dot"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                  <div className="theme-option-info">
                    <span className="theme-option-name font-cluster">
                      {opt.name}
                      {opt.id === 'primary' && <span className="theme-default-tag">DEFAULT</span>}
                    </span>
                    <span className="theme-option-sub">{opt.subtitle}</span>
                  </div>
                  <span className={`theme-option-check ${selected ? 'on' : ''}`}>
                    {selected && <Check size={12} strokeWidth={3} />}
                  </span>
                </button>
              )
            })}
          </div>
        </section>

        {/* Center Square Google Map Navigation */}
        <section className="cockpit-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="cockpit-card-header" style={{ marginBottom: 0 }}>
            <h2 className="card-title">
              <MapPin size={15} color="var(--accent)" />
              Google Map in Cluster Center
            </h2>
            <span className={`badge ${mapConfig.enabled ? 'badge-ok' : 'badge-warn'}`}>
              {mapConfig.enabled ? 'MAP ON' : 'NORMAL VIEW'}
            </span>
          </div>

          <span className="card-sub">
            When ON, Google Maps fills the center square. Any change to P/R/N/D, indicators, lights, doors, or warnings switches back to the normal vehicle screen and returns to the map 3 seconds later.
          </span>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className={`ctrl-btn ${mapConfig.enabled ? 'success active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => onUpdateMapConfig({ ...mapConfig, enabled: true })}
            >
              <MapPin size={14} /> Map ON
            </button>
            <button
              type="button"
              className={`ctrl-btn ${!mapConfig.enabled ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => onUpdateMapConfig({ ...mapConfig, enabled: false })}
            >
              Normal Screen (Map OFF)
            </button>
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            <input
              type="text"
              className="map-query-input"
              value={mapDraft}
              placeholder="City, address, or lat,lng"
              onChange={(e) => setMapDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && mapDraft.trim()) {
                  onUpdateMapConfig({ enabled: mapConfig.enabled, query: mapDraft.trim() })
                }
              }}
            />
            <button
              type="button"
              className="ctrl-btn active"
              onClick={() =>
                onUpdateMapConfig({
                  enabled: mapConfig.enabled,
                  query: mapDraft.trim() || 'Bengaluru',
                })
              }
            >
              Apply
            </button>
            <button
              type="button"
              className="ctrl-btn"
              title="Use current GPS location"
              onClick={handleUseGps}
            >
              <Compass size={14} /> GPS
            </button>
          </div>

          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {MAP_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                className={`ctrl-btn ${mapConfig.query === p.query ? 'active' : ''}`}
                style={{ padding: '4px 10px', fontSize: '0.68rem' }}
                onClick={() => {
                  setMapDraft(p.query)
                  onUpdateMapConfig({ ...mapConfig, query: p.query })
                }}
              >
                {p.label}
              </button>
            ))}
          </div>

          {gpsStatus && (
            <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>{gpsStatus}</span>
          )}
        </section>
      </div>
    </div>
  )
}
