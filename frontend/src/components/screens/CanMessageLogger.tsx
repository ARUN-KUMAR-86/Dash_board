import React, { useEffect, useState } from 'react'
import { Database, Download, Pause, Play, Settings2, Trash2 } from 'lucide-react'
import { CANMode, TelemetryPayload } from '../../types/telemetry'

interface Props {
  telemetry: TelemetryPayload
  configureBus: (cfg: { transport?: string; channel?: string; baudrate?: number; mode?: CANMode }) => Promise<unknown>
  setLoggerPaused: (p: boolean) => void
  clearLogs: () => void
}

interface DbMessage {
  name: string
  standard_id: string
  extended_id: string
  ecu: string
  dlc: number
  period_ms: number
  timeout_ms: number
  description: string
  signals: { name: string; start_bit: number; bit_length: number; scale: number; offset: number; unit: string }[]
}

export const CanMessageLogger: React.FC<Props> = ({
  telemetry,
  configureBus,
  setLoggerPaused,
  clearLogs,
}) => {
  const [dbMessages, setDbMessages] = useState<DbMessage[]>([])
  const [configMsg, setConfigMsg] = useState<string | null>(null)
  const [selectedTransport, setSelectedTransport] = useState(
    telemetry.bus.transport.startsWith('socketcan') ? 'socketcan' : 'internal'
  )

  useEffect(() => {
    fetch('/api/database')
      .then((r) => r.json())
      .then((d) => setDbMessages(d.messages || []))
      .catch(() => {})
  }, [])

  const applyBusChange = async (cfg: { transport?: string; baudrate?: number; mode?: CANMode }) => {
    const res = (await configureBus(cfg)) as { notice?: string; transport?: string } | null
    if (res?.notice) {
      setConfigMsg(res.notice)
    } else if (res?.transport) {
      setConfigMsg(`Active bus updated: ${res.transport}`)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Protocol & Transport Config */}
      <section className="cockpit-card">
        <div className="cockpit-card-header">
          <div>
            <h2 className="card-title">
              <Settings2 size={16} /> CAN Bus Protocol & Logger Configuration
            </h2>
            <p className="card-sub">
              Switch between CAN 2.0A (11-bit), CAN 2.0B (29-bit), and CAN FD (12-byte payload), configurable baud rates, and transport backend.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className={`ctrl-btn ${telemetry.logger.paused ? 'warn active' : ''}`}
              onClick={() => setLoggerPaused(!telemetry.logger.paused)}
            >
              {telemetry.logger.paused ? <Play size={14} /> : <Pause size={14} />}
              {telemetry.logger.paused ? 'Resume Log' : 'Pause Log'}
            </button>
            <a className="ctrl-btn" href="/api/logs/export" download="can_bus_log.csv">
              <Download size={14} /> Export CSV
            </a>
            <button type="button" className="ctrl-btn danger" onClick={clearLogs}>
              <Trash2 size={14} /> Clear
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          <div>
            <div className="mini-stat-label" style={{ marginBottom: 6 }}>Frame Format Mode</div>
            <div style={{ display: 'flex', gap: 6 }}>
              {(['CAN_2_0A', 'CAN_2_0B', 'CAN_FD'] as CANMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`ctrl-btn ${telemetry.bus.mode === m ? 'active' : ''}`}
                  style={{ flex: 1, fontSize: '0.7rem' }}
                  onClick={() => applyBusChange({ mode: m })}
                >
                  {m.replace('CAN_', '').replace('_', '.')}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mini-stat-label" style={{ marginBottom: 6 }}>Baud Rate (kbps)</div>
            <div style={{ display: 'flex', gap: 6 }}>
              {[125_000, 250_000, 500_000, 1_000_000].map((b) => (
                <button
                  key={b}
                  type="button"
                  className={`ctrl-btn ${telemetry.bus.baudrate === b ? 'active' : ''}`}
                  style={{ flex: 1, fontSize: '0.7rem' }}
                  onClick={() => applyBusChange({ baudrate: b })}
                >
                  {b / 1000}k
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mini-stat-label" style={{ marginBottom: 6 }}>CAN Transport</div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className={`ctrl-btn ${selectedTransport === 'internal' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => {
                  setSelectedTransport('internal')
                  applyBusChange({ transport: 'internal' })
                }}
              >
                Internal Bus
              </button>
              <button
                type="button"
                className={`ctrl-btn ${selectedTransport === 'socketcan' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => {
                  setSelectedTransport('socketcan')
                  applyBusChange({ transport: 'socketcan' })
                }}
              >
                SocketCAN (vcan0)
              </button>
            </div>
          </div>

          <div className="kpi-box" style={{ padding: '8px 12px' }}>
            <span className="kpi-label">Buffer Usage</span>
            <span className="font-mono-can" style={{ fontSize: '0.95rem', fontWeight: 600 }}>
              {telemetry.logger.buffered} / {telemetry.logger.capacity} ({telemetry.logger.total_logged.toLocaleString()} total)
            </span>
          </div>
        </div>

        {(configMsg || telemetry.notice) && (
          <div style={{ marginTop: 10, fontSize: '0.74rem', color: '#fcd34d' }}>
            {configMsg || telemetry.notice}
          </div>
        )}
      </section>

      {/* CAN Message Database Spec Table */}
      <section className="cockpit-card">
        <div className="cockpit-card-header">
          <div>
            <h2 className="card-title">
              <Database size={16} /> CAN Message Database & Signal Encoding Specification
            </h2>
            <p className="card-sub">Intel little-endian bit packing with physical scaling and offset conversion</p>
          </div>
        </div>

        <div className="data-table-wrap">
          <table className="can-table">
            <thead>
              <tr>
                <th>Std ID (11-bit)</th>
                <th>Ext ID (29-bit)</th>
                <th>Message</th>
                <th>ECU</th>
                <th>DLC</th>
                <th>Period</th>
                <th>Timeout</th>
                <th>Signals (scale / offset)</th>
              </tr>
            </thead>
            <tbody>
              {dbMessages.map((m) => {
                const mh = telemetry.vehicle.message_health[m.name]
                return (
                  <tr key={m.name}>
                    <td className="font-mono-can" style={{ color: 'var(--accent)', fontWeight: 600 }}>
                      {m.standard_id}
                    </td>
                    <td className="font-mono-can" style={{ color: '#94a3b8' }}>
                      {m.extended_id}
                    </td>
                    <td>
                      <strong>{m.name}</strong>
                      {mh?.timeout && (
                        <span className="badge badge-crit" style={{ marginLeft: 6 }}>
                          TMO
                        </span>
                      )}
                    </td>
                    <td>
                      <span className="badge badge-info">{m.ecu}</span>
                    </td>
                    <td className="font-mono-can">{m.dlc}</td>
                    <td className="font-mono-can">{m.period_ms} ms</td>
                    <td className="font-mono-can">{m.timeout_ms} ms</td>
                    <td className="font-mono-can" style={{ fontSize: '0.68rem', color: '#cbd5e1', whiteSpace: 'normal', minWidth: 280 }}>
                      {m.signals
                        .map((s) => `${s.name}(${s.bit_length}b, ×${s.scale}${s.offset ? `${s.offset > 0 ? '+' : ''}${s.offset}` : ''}${s.unit ? ` ${s.unit}` : ''})`)
                        .join(' · ')}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
