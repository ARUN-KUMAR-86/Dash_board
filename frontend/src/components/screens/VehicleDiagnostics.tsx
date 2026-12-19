import React from 'react'
import { CheckCircle2, ShieldAlert, Trash2, Zap } from 'lucide-react'
import { TelemetryPayload } from '../../types/telemetry'

interface Props {
  telemetry: TelemetryPayload
  setFault: (name: string, value: unknown, ecu?: string) => void
  clearFaults: () => void
}

export const VehicleDiagnostics: React.FC<Props> = ({
  telemetry,
  setFault,
  clearFaults,
}) => {
  const { faults, active_dtcs, cleared_dtcs, health_score } = telemetry.diagnostics

  const faultButtons = [
    {
      label: 'CAN Bus Disconnect',
      desc: 'Severs the virtual CAN bus link (U0001)',
      active: faults.can_bus_disconnect,
      onClick: () => setFault('can_bus_disconnect', !faults.can_bus_disconnect),
    },
    {
      label: 'Engine Overheating',
      desc: 'Forces coolant > 120°C and overheat lamp (P0217)',
      active: faults.engine_overheat,
      onClick: () => setFault('engine_overheat', !faults.engine_overheat),
    },
    {
      label: 'Low Battery Voltage',
      desc: 'Drops 12V bus below 11V (P0562)',
      active: faults.low_battery,
      onClick: () => setFault('low_battery', !faults.low_battery),
    },
    {
      label: 'Low Fuel Reserve',
      desc: 'Clamps fuel level into reserve zone (P0463)',
      active: faults.low_fuel,
      onClick: () => setFault('low_fuel', !faults.low_fuel),
    },
    {
      label: 'Sensor Malfunction',
      desc: 'Raises MIL & transmission fault flags (P0102)',
      active: faults.sensor_malfunction,
      onClick: () => setFault('sensor_malfunction', !faults.sensor_malfunction),
    },
    {
      label: 'Invalid CAN Signal',
      desc: 'Corrupts ECM EngineRPM 0x101 payload (U0401)',
      active: faults.invalid_signal,
      onClick: () => setFault('invalid_signal', !faults.invalid_signal),
    },
    {
      label: 'Msg Timeout: 0x100 Speed',
      desc: 'Drops ABS VehicleSpeed frame (U0121)',
      active: faults.message_timeout_id === 0x100,
      onClick: () =>
        setFault('message_timeout_id', faults.message_timeout_id === 0x100 ? null : 0x100),
    },
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="kpi-grid">
        <div className="kpi-box">
          <span className="kpi-label">Vehicle Health Index</span>
          <span
            className="kpi-value"
            style={{ color: health_score >= 85 ? '#34d399' : health_score >= 60 ? '#fbbf24' : '#f87171' }}
          >
            {health_score}%
          </span>
        </div>
        <div className="kpi-box">
          <span className="kpi-label">Active DTCs</span>
          <span className="kpi-value" style={{ color: active_dtcs.length > 0 ? '#f87171' : '#34d399' }}>
            {active_dtcs.length}
          </span>
        </div>
        <div className="kpi-box">
          <span className="kpi-label">Cleared History</span>
          <span className="kpi-value">{cleared_dtcs.length}</span>
        </div>
        <div className="kpi-box">
          <span className="kpi-label">Invalid Frames</span>
          <span className="kpi-value" style={{ color: telemetry.bus.invalid_frames > 0 ? '#fbbf24' : '#34d399' }}>
            {telemetry.bus.invalid_frames}
          </span>
        </div>
      </div>

      {/* Fault Injection Panel */}
      <section className="cockpit-card">
        <div className="cockpit-card-header">
          <div>
            <h2 className="card-title">
              <Zap size={16} /> Fault Injection Environment
            </h2>
            <p className="card-sub">
              Inject hardware, CAN bus, or sensor faults and observe real-time warnings on the instrument cluster.
            </p>
          </div>
          <button type="button" className="ctrl-btn success active" onClick={clearFaults}>
            <Trash2 size={14} /> Clear All Faults & DTCs
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10 }}>
          {faultButtons.map((fb) => (
            <button
              key={fb.label}
              type="button"
              onClick={fb.onClick}
              className={`cockpit-card ${fb.active ? '' : ''}`}
              style={{
                textAlign: 'left',
                cursor: 'pointer',
                padding: 12,
                borderColor: fb.active ? 'rgba(239,68,68,0.8)' : 'var(--border-subtle)',
                background: fb.active ? 'rgba(127,29,29,0.28)' : 'rgba(6,10,18,0.75)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <strong style={{ fontSize: '0.8rem', color: fb.active ? '#fca5a5' : '#f1f5f9' }}>
                  {fb.label}
                </strong>
                <span className={`badge ${fb.active ? 'badge-crit' : 'badge-ok'}`}>
                  {fb.active ? 'ACTIVE' : 'NORMAL'}
                </span>
              </div>
              <p style={{ fontSize: '0.7rem', color: '#94a3b8' }}>{fb.desc}</p>
            </button>
          ))}
        </div>

        <div style={{ marginTop: 12 }}>
          <div className="mini-stat-label" style={{ marginBottom: 6 }}>ECU Communication Loss Injection</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {Object.entries(faults.ecu_comm_loss).map(([ecuId, lost]) => (
              <button
                key={ecuId}
                type="button"
                className={`ctrl-btn ${lost ? 'danger active' : ''}`}
                onClick={() => setFault('ecu_comm_loss', !lost, ecuId)}
              >
                {ecuId}: {lost ? 'LOST' : 'OK'}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Active DTC Table */}
      <section className="cockpit-card">
        <div className="cockpit-card-header">
          <h2 className="card-title">
            <ShieldAlert size={16} /> Active Diagnostic Trouble Codes ({active_dtcs.length})
          </h2>
        </div>
        <div className="data-table-wrap" style={{ maxHeight: 260 }}>
          <table className="can-table">
            <thead>
              <tr>
                <th>DTC Code</th>
                <th>Severity</th>
                <th>ECU</th>
                <th>Title</th>
                <th>Description</th>
                <th>Count</th>
                <th>Last Seen</th>
              </tr>
            </thead>
            <tbody>
              {active_dtcs.map((d) => (
                <tr key={d.code}>
                  <td className="font-mono-can" style={{ color: '#fca5a5', fontWeight: 700 }}>
                    {d.code}
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        d.severity === 'CRITICAL'
                          ? 'badge-crit'
                          : d.severity === 'WARNING'
                            ? 'badge-warn'
                            : 'badge-info'
                      }`}
                    >
                      {d.severity}
                    </span>
                  </td>
                  <td>
                    <span className="badge badge-info">{d.ecu}</span>
                  </td>
                  <td style={{ fontWeight: 600 }}>{d.title}</td>
                  <td style={{ color: '#cbd5e1', whiteSpace: 'normal' }}>{d.description}</td>
                  <td className="font-mono-can">{d.occurrences}</td>
                  <td className="font-mono-can" style={{ color: '#94a3b8' }}>
                    {new Date(d.last_seen * 1000).toLocaleTimeString()}
                  </td>
                </tr>
              ))}
              {active_dtcs.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 24, color: '#34d399' }}>
                    <CheckCircle2 size={16} style={{ verticalAlign: 'middle', marginRight: 6 }} />
                    No active diagnostic trouble codes. All vehicle systems nominal.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Cleared DTC History */}
      <section className="cockpit-card">
        <div className="cockpit-card-header">
          <h2 className="card-title">Cleared Fault History ({cleared_dtcs.length})</h2>
        </div>
        <div className="data-table-wrap" style={{ maxHeight: 220 }}>
          <table className="can-table">
            <thead>
              <tr>
                <th>DTC Code</th>
                <th>Severity</th>
                <th>ECU</th>
                <th>Title</th>
                <th>Cleared At</th>
                <th>Total Occurrences</th>
              </tr>
            </thead>
            <tbody>
              {cleared_dtcs.map((d, i) => (
                <tr key={`${d.code}-${d.cleared_at}-${i}`}>
                  <td className="font-mono-can" style={{ color: '#94a3b8', fontWeight: 600 }}>
                    {d.code}
                  </td>
                  <td>
                    <span className="badge badge-ok">{d.severity}</span>
                  </td>
                  <td>{d.ecu}</td>
                  <td>{d.title}</td>
                  <td className="font-mono-can" style={{ color: '#94a3b8' }}>
                    {d.cleared_at ? new Date(d.cleared_at * 1000).toLocaleTimeString() : '--'}
                  </td>
                  <td className="font-mono-can">{d.occurrences}</td>
                </tr>
              ))}
              {cleared_dtcs.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 18, color: '#64748b' }}>
                    No cleared faults recorded in this session.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
