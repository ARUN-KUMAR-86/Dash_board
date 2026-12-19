import React, { useEffect, useState } from 'react'
import {
  Activity,
  Cpu,
  FileText,
  Gauge,
  KeyRound,
  MapPin,
  Maximize2,
  Minimize2,
  Send,
  ShieldAlert,
  Sliders,
  Thermometer,
} from 'lucide-react'
import { ScreenId, TelemetryPayload } from '../types/telemetry'

interface Props {
  activeScreen: ScreenId
  onSelectScreen: (s: ScreenId) => void
  telemetry: TelemetryPayload | null
  wsConnected: boolean
  onTriggerKeyStart: () => void
  startupActive: boolean
  mapEnabled: boolean
  onToggleMap: () => void
}

const NAV_ITEMS: { id: ScreenId; label: string; icon: React.ReactNode }[] = [
  { id: 'dashboard', label: 'Cluster', icon: <Gauge size={14} /> },
  { id: 'can-tx', label: 'CAN TX', icon: <Send size={14} /> },
  { id: 'can-monitor', label: 'CAN Monitor', icon: <Activity size={14} /> },
  { id: 'ecu-monitor', label: 'ECUs', icon: <Cpu size={14} /> },
  { id: 'controls', label: 'Controls', icon: <Sliders size={14} /> },
  { id: 'logger', label: 'Logger', icon: <FileText size={14} /> },
  { id: 'diagnostics', label: 'Diagnostics', icon: <ShieldAlert size={14} /> },
]

export const ClusterTopBar: React.FC<Props> = ({
  activeScreen,
  onSelectScreen,
  telemetry,
  wsConnected,
  onTriggerKeyStart,
  startupActive,
  mapEnabled,
  onToggleMap,
}) => {
  const [now, setNow] = useState(new Date())
  const [isFullscreen, setIsFullscreen] = useState(false)

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000)
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onFs)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('fullscreenchange', onFs)
    }
  }, [])

  const toggleFullscreen = async () => {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen?.()
    } else {
      await document.exitFullscreen?.()
    }
  }

  const dtcCount = telemetry?.diagnostics.active_count ?? 0
  const busConnected = Boolean(wsConnected && telemetry?.bus.connected)
  const outTemp = telemetry?.vehicle.signals.outside_temp_c
  const tempTimedOut = telemetry?.vehicle.timeouts.includes('CoolantTemp')
  const modeLabel = telemetry?.bus.mode.replace('CAN_', '').replace('_', '.') ?? '2.0A'
  const baudKbps = telemetry ? Math.round(telemetry.bus.baudrate / 1000) : 500

  return (
    <header className="cluster-topbar">
      <div className="brand-mark">
        <span className="brand-dot" />
        <span>APEX // CAN</span>
      </div>

      <nav className="nav-tabs" aria-label="Primary instrument cluster views">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`nav-tab ${activeScreen === item.id ? 'active' : ''}`}
            onClick={() => onSelectScreen(item.id)}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.id === 'diagnostics' && dtcCount > 0 && (
              <span className="nav-badge">{dtcCount}</span>
            )}
          </button>
        ))}
      </nav>

      <div className="topbar-meta">
        <span className={`meta-pill ${busConnected ? 'ok' : 'err'}`}>
          <span>{busConnected ? 'CAN ONLINE' : 'CAN OFFLINE'}</span>
          <span style={{ opacity: 0.7 }}>
            {modeLabel} · {baudKbps}k
          </span>
        </span>
        <span className="meta-pill">
          <Thermometer size={12} />
          <span>{tempTimedOut || outTemp === undefined ? '--°C' : `${Math.round(outTemp)}°C`}</span>
        </span>
        <span className="meta-pill" style={{ minWidth: 118, justifyContent: 'center' }}>
          <span>
            {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </span>
          <span style={{ opacity: 0.55 }}>
            {now.toLocaleDateString([], { month: 'short', day: '2-digit' })}
          </span>
        </span>
        <button
          type="button"
          className={`icon-btn map-btn ${mapEnabled ? 'map-on' : ''}`}
          title={mapEnabled ? 'Turn Off Google Map in Cluster' : 'Show Google Map in Cluster'}
          onClick={onToggleMap}
        >
          <MapPin size={14} />
        </button>
        <button
          type="button"
          className={`icon-btn key-btn ${telemetry?.controls.ignition_state === 0 ? 'key-off' : ''} ${startupActive ? 'key-active' : ''}`}
          title={
            telemetry?.controls.ignition_state === 0
              ? 'Plug Key & Start Ignition'
              : 'Replay Key-On Startup Animation'
          }
          onClick={onTriggerKeyStart}
        >
          <KeyRound size={14} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title="Toggle full-screen"
          onClick={toggleFullscreen}
        >
          {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </button>
      </div>
    </header>
  )
}
