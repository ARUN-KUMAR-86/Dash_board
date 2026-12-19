import React from 'react'
import { Cpu, Power } from 'lucide-react'
import { TelemetryPayload } from '../../types/telemetry'

interface Props {
  telemetry: TelemetryPayload
  toggleEcu: (ecuId: string, enabled: boolean) => void
}

export const VirtualEcuMonitor: React.FC<Props> = ({ telemetry, toggleEcu }) => {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <section className="cockpit-card">
        <div className="cockpit-card-header">
          <div>
            <h2 className="card-title">
              <Cpu size={16} /> Virtual Vehicle ECU Network (6 Nodes)
            </h2>
            <p className="card-sub">
              Disable any ECU node to immediately simulate loss of communication and verify real CAN timeout detection on the cluster.
            </p>
          </div>
          <span className="meta-pill ok">
            Active: {telemetry.ecus.filter((e) => e.state === 'ACTIVE').length} / {telemetry.ecus.length}
          </span>
        </div>

        <div className="ecu-grid">
          {telemetry.ecus.map((ecu) => {
            const isOnline = ecu.state === 'ACTIVE'
            const badgeClass =
              ecu.state === 'ACTIVE' ? 'badge-ok' : ecu.state === 'BUS_OFF' ? 'badge-warn' : 'badge-crit'
            return (
              <div key={ecu.ecu_id} className={`ecu-card ${!isOnline ? 'offline' : ''}`}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div>
                    <div className="font-cluster" style={{ fontSize: '1.15rem', fontWeight: 700 }}>
                      {ecu.ecu_id}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>{ecu.name}</div>
                  </div>
                  <span className={`badge ${badgeClass}`}>{ecu.state}</span>
                </div>

                <p style={{ fontSize: '0.73rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                  {ecu.role}
                </p>

                <div style={{ display: 'flex', gap: 12, fontSize: '0.75rem' }}>
                  <div>
                    <div className="mini-stat-label">TX Frames</div>
                    <div className="font-mono-can" style={{ fontWeight: 600 }}>
                      {ecu.tx_count.toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div className="mini-stat-label">TX Errors</div>
                    <div
                      className="font-mono-can"
                      style={{ fontWeight: 600, color: ecu.error_count > 0 ? '#f87171' : '#34d399' }}
                    >
                      {ecu.error_count}
                    </div>
                  </div>
                  <div>
                    <div className="mini-stat-label">Last TX</div>
                    <div className="font-mono-can" style={{ color: '#94a3b8' }}>
                      {ecu.last_tx_time
                        ? new Date(ecu.last_tx_time * 1000).toLocaleTimeString()
                        : '--'}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {ecu.messages.map((m) => {
                    const mh = telemetry.vehicle.message_health[m]
                    const timedOut = mh?.timeout
                    return (
                      <span
                        key={m}
                        className={`badge ${timedOut ? 'badge-crit' : 'badge-info'}`}
                        title={
                          timedOut
                            ? `${m} TIMED OUT`
                            : `${m} last RX ${mh?.last_rx_age_ms ?? 0} ms ago`
                        }
                      >
                        {m} {timedOut ? '(TMO)' : `(${Math.round(mh?.last_rx_age_ms ?? 0)}ms)`}
                      </span>
                    )
                  })}
                </div>

                <button
                  type="button"
                  className={`ctrl-btn ${ecu.enabled ? 'danger' : 'success active'}`}
                  onClick={() => toggleEcu(ecu.ecu_id, !ecu.enabled)}
                >
                  <Power size={13} />
                  {ecu.enabled ? `Simulate ${ecu.ecu_id} Power Loss` : `Restore ${ecu.ecu_id} Online`}
                </button>
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}
