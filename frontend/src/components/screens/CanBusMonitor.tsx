import React, { useMemo, useState } from 'react'
import { Download, Pause, Play, Trash2 } from 'lucide-react'
import { TelemetryPayload } from '../../types/telemetry'

interface Props {
  telemetry: TelemetryPayload
  setLoggerPaused: (p: boolean) => void
  clearLogs: () => void
}

const ECUS = ['ALL', 'ECM', 'TCM', 'BCM', 'ICM', 'BMS', 'ABS']

export const CanBusMonitor: React.FC<Props> = ({
  telemetry,
  setLoggerPaused,
  clearLogs,
}) => {
  const [filterId, setFilterId] = useState('')
  const [filterEcu, setFilterEcu] = useState('ALL')
  const [filterDir, setFilterDir] = useState('ALL')
  const [search, setSearch] = useState('')

  const paused = telemetry.logger.paused

  const filtered = useMemo(() => {
    const idNorm = filterId.trim().toLowerCase()
    const q = search.trim().toLowerCase()
    return telemetry.recent_frames
      .filter((f) => {
        if (idNorm && !f.id_hex.toLowerCase().includes(idNorm)) return false
        if (filterEcu !== 'ALL' && f.ecu.toUpperCase() !== filterEcu) return false
        if (filterDir !== 'ALL' && f.direction !== filterDir) return false
        if (q) {
          const hay = `${f.id_hex} ${f.ecu} ${f.message_name} ${f.data} ${f.decoded_summary}`.toLowerCase()
          if (!hay.includes(q)) return false
        }
        return true
      })
      .slice()
      .reverse()
  }, [telemetry.recent_frames, filterId, filterEcu, filterDir, search])

  const exportUrl = `/api/logs/export?can_id=${encodeURIComponent(filterId)}&ecu=${encodeURIComponent(
    filterEcu
  )}&direction=${encodeURIComponent(filterDir)}&search=${encodeURIComponent(search)}`

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="kpi-grid">
        <div className="kpi-box">
          <span className="kpi-label">Transport</span>
          <span className="kpi-value" style={{ fontSize: '1.05rem' }}>
            {telemetry.bus.transport.toUpperCase()}
          </span>
        </div>
        <div className="kpi-box">
          <span className="kpi-label">Bus Load</span>
          <span className="kpi-value">{telemetry.bus.bus_load_pct.toFixed(2)}%</span>
        </div>
        <div className="kpi-box">
          <span className="kpi-label">Frame Rate</span>
          <span className="kpi-value">{telemetry.bus.frames_per_sec} fps</span>
        </div>
        <div className="kpi-box">
          <span className="kpi-label">TX / RX Frames</span>
          <span className="kpi-value" style={{ fontSize: '1.05rem' }}>
            {telemetry.bus.total_tx} / {telemetry.bus.total_rx}
          </span>
        </div>
        <div className="kpi-box">
          <span className="kpi-label">Errors (TX/RX/Dec)</span>
          <span
            className="kpi-value"
            style={{
              fontSize: '1.05rem',
              color:
                telemetry.bus.tx_errors + telemetry.bus.rx_errors + telemetry.bus.decode_errors > 0
                  ? '#f87171'
                  : '#34d399',
            }}
          >
            {telemetry.bus.tx_errors}/{telemetry.bus.rx_errors}/{telemetry.bus.decode_errors}
          </span>
        </div>
        <div className="kpi-box">
          <span className="kpi-label">Timeouts</span>
          <span
            className="kpi-value"
            style={{
              color: telemetry.vehicle.timeouts.length > 0 ? '#f87171' : '#34d399',
            }}
          >
            {telemetry.vehicle.timeouts.length}
          </span>
        </div>
      </div>

      <section className="cockpit-card">
        <div className="cockpit-card-header">
          <div>
            <h2 className="card-title">Live CAN Bus Monitor</h2>
            <p className="card-sub">
              Showing {filtered.length} frames · Mode: {telemetry.bus.mode} ·{' '}
              {Math.round(telemetry.bus.baudrate / 1000)} kbps
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`ctrl-btn ${paused ? 'warn active' : ''}`}
              onClick={() => setLoggerPaused(!paused)}
            >
              {paused ? <Play size={14} /> : <Pause size={14} />}
              {paused ? 'Resume' : 'Pause'}
            </button>
            <a className="ctrl-btn" href={exportUrl} download="can_bus_log.csv">
              <Download size={14} />
              Export CSV
            </a>
            <button type="button" className="ctrl-btn danger" onClick={clearLogs}>
              <Trash2 size={14} />
              Clear
            </button>
          </div>
        </div>

        <div className="filter-bar">
          <input
            className="form-input font-mono-can"
            placeholder="Filter CAN ID (e.g. 0x101)"
            value={filterId}
            onChange={(e) => setFilterId(e.target.value)}
            style={{ width: 190 }}
          />
          <select
            className="form-select"
            value={filterEcu}
            onChange={(e) => setFilterEcu(e.target.value)}
          >
            {ECUS.map((e) => (
              <option key={e} value={e}>
                ECU: {e}
              </option>
            ))}
          </select>
          <select
            className="form-select"
            value={filterDir}
            onChange={(e) => setFilterDir(e.target.value)}
          >
            <option value="ALL">Dir: ALL</option>
            <option value="TX">TX Only</option>
            <option value="RX">RX Only</option>
          </select>
          <input
            className="form-input"
            placeholder="Search message, bytes, or decoded signal..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ flex: 1, minWidth: 220 }}
          />
        </div>

        <div className="data-table-wrap">
          <table className="can-table">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>CAN ID</th>
                <th>DLC</th>
                <th>Data Bytes (Hex)</th>
                <th>ECU</th>
                <th>Freq</th>
                <th>Decoded Signal</th>
                <th>Direction</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((f, idx) => (
                <tr key={`${f.sequence}-${f.direction}-${idx}`}>
                  <td className="font-mono-can" style={{ color: '#94a3b8' }}>
                    {new Date(f.timestamp * 1000).toISOString().slice(11, 23)}
                  </td>
                  <td className="font-mono-can" style={{ color: 'var(--accent)', fontWeight: 600 }}>
                    {f.id_hex}
                  </td>
                  <td className="font-mono-can">{f.dlc}</td>
                  <td className="font-mono-can" style={{ color: '#e2e8f0' }}>
                    {f.data}
                  </td>
                  <td>
                    <span className="badge badge-info">{f.ecu}</span>
                  </td>
                  <td className="font-mono-can" style={{ color: '#94a3b8' }}>
                    {f.freq_hz ? `${f.freq_hz.toFixed(1)} Hz` : '--'}
                  </td>
                  <td style={{ color: '#cbd5e1', maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    <strong style={{ color: '#f8fafc', marginRight: 6 }}>{f.message_name}</strong>
                    {f.decoded_summary}
                  </td>
                  <td>
                    <span className={`badge ${f.direction === 'TX' ? 'badge-tx' : 'badge-rx'}`}>
                      {f.direction}
                    </span>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: 28, color: '#64748b' }}>
                    No CAN frames match the active filter.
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
