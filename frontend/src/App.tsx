import React, { useRef, useState } from 'react'
import { ClusterTopBar } from './components/ClusterTopBar'
import { MainDashboard } from './components/screens/MainDashboard'
import { CanTransmitter } from './components/screens/CanTransmitter'
import { CanBusMonitor } from './components/screens/CanBusMonitor'
import { VirtualEcuMonitor } from './components/screens/VirtualEcuMonitor'
import { VehicleControlPanel } from './components/screens/VehicleControlPanel'
import { CanMessageLogger } from './components/screens/CanMessageLogger'
import { VehicleDiagnostics } from './components/screens/VehicleDiagnostics'
import { useCanStream } from './hooks/useCanStream'
import { useStartupSequence } from './hooks/useStartupSequence'
import { useAutoDriveTest } from './hooks/useAutoDriveTest'
import { ScreenId } from './types/telemetry'
import { DashboardThemeId, THEME_STORAGE_KEY, loadSavedTheme } from './types/theme'
import { ClusterMapConfig, loadSavedMapConfig, saveMapConfig } from './types/map'
import { Pause, Play, Square } from 'lucide-react'

function App() {
  const [activeScreen, setActiveScreen] = useState<ScreenId>('dashboard')
  const [theme, setTheme] = useState<DashboardThemeId>(loadSavedTheme)
  const [mapConfig, setMapConfig] = useState<ClusterMapConfig>(loadSavedMapConfig)

  const handleSelectTheme = (next: DashboardThemeId) => {
    setTheme(next)
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next)
    } catch {
      // ignore storage errors
    }
  }

  const handleUpdateMapConfig = (next: ClusterMapConfig) => {
    setMapConfig(next)
    saveMapConfig(next)
  }

  const handleToggleMap = () => {
    handleUpdateMapConfig({ ...mapConfig, enabled: !mapConfig.enabled })
  }
  const {
    telemetry,
    wsConnected,
    lastError,
    sendControls,
    toggleEcu,
    setFault,
    clearFaults,
    configureBus,
    setLoggerPaused,
    clearLogs,
    sendRawFrame,
    sendSignalMessage,
    addTxJob,
    toggleTxJob,
    deleteTxJob,
    clearTxOverrides,
  } = useCanStream()

  const startup = useStartupSequence(
    Boolean(telemetry),
    telemetry?.controls.ignition_state,
    telemetry?.controls.engine_running
  )

  const mapConfigRef = useRef(mapConfig)
  mapConfigRef.current = mapConfig
  const themeRef = useRef(theme)
  themeRef.current = theme

  const autoTest = useAutoDriveTest({
    sendControls,
    sendSignalMessage,
    sendRawFrame,
    clearTxOverrides,
    setFault,
    clearFaults,
    toggleEcu,
    configureBus,
    getMapConfig: () => mapConfigRef.current,
    updateMapConfig: handleUpdateMapConfig,
    getTheme: () => themeRef.current,
    setTheme: handleSelectTheme,
  })

  const handleKeyStart = () => {
    setActiveScreen('dashboard')
    if (telemetry?.controls.ignition_state === 0) {
      sendControls({ ignition_state: 2, engine_running: true })
    }
    startup.triggerStartup()
  }

  const clusterMode = telemetry?.controls.cluster_mode ?? 0
  const modeClass = clusterMode === 1 ? 'mode-sport' : clusterMode === 2 ? 'mode-eco' : ''
  const themeClass = theme === 'primary' ? '' : `theme-${theme}`

  return (
    <div className={`app-shell ${modeClass} ${themeClass}`}>
      <ClusterTopBar
        activeScreen={activeScreen}
        onSelectScreen={setActiveScreen}
        telemetry={telemetry}
        wsConnected={wsConnected}
        onTriggerKeyStart={handleKeyStart}
        startupActive={startup.active}
        mapEnabled={mapConfig.enabled}
        onToggleMap={handleToggleMap}
      />

      <main className="app-content">
        {lastError && (
          <div className="cluster-timeout-banner" style={{ justifyContent: 'flex-start' }}>
            <span>{lastError}</span>
          </div>
        )}

        {!telemetry ? (
          <div
            className="cockpit-card"
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              minHeight: 420,
            }}
          >
            <div className="brand-dot" style={{ width: 14, height: 14 }} />
            <div className="font-cluster" style={{ fontSize: '1.1rem', letterSpacing: '0.12em' }}>
              CONNECTING TO VIRTUAL CAN BUS...
            </div>
            <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
              Waiting for live frames from backend WebSocket `/ws/telemetry`
            </div>
          </div>
        ) : (
          <>
            {activeScreen === 'dashboard' && (
              <MainDashboard
                telemetry={telemetry}
                sendControls={sendControls}
                startup={startup}
                mapConfig={mapConfig}
              />
            )}
            {activeScreen === 'can-tx' && (
              <CanTransmitter
                telemetry={telemetry}
                autoTest={autoTest}
                onViewCluster={() => setActiveScreen('dashboard')}
                sendRawFrame={sendRawFrame}
                sendSignalMessage={sendSignalMessage}
                addTxJob={addTxJob}
                toggleTxJob={toggleTxJob}
                deleteTxJob={deleteTxJob}
                clearTxOverrides={clearTxOverrides}
              />
            )}
            {activeScreen === 'can-monitor' && (
              <CanBusMonitor
                telemetry={telemetry}
                setLoggerPaused={setLoggerPaused}
                clearLogs={clearLogs}
              />
            )}
            {activeScreen === 'ecu-monitor' && (
              <VirtualEcuMonitor telemetry={telemetry} toggleEcu={toggleEcu} />
            )}
            {activeScreen === 'controls' && (
              <VehicleControlPanel
                telemetry={telemetry}
                sendControls={sendControls}
                theme={theme}
                onSelectTheme={handleSelectTheme}
                mapConfig={mapConfig}
                onUpdateMapConfig={handleUpdateMapConfig}
              />
            )}
            {activeScreen === 'logger' && (
              <CanMessageLogger
                telemetry={telemetry}
                configureBus={configureBus}
                setLoggerPaused={setLoggerPaused}
                clearLogs={clearLogs}
              />
            )}
            {activeScreen === 'diagnostics' && (
              <VehicleDiagnostics
                telemetry={telemetry}
                setFault={setFault}
                clearFaults={clearFaults}
              />
            )}
          </>
        )}
      </main>

      {autoTest.running && activeScreen !== 'can-tx' && (
        <div className="auto-hud-pill" role="status" aria-live="polite">
          <div className="auto-hud-meta">
            <span className="auto-hud-dot" />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span className="font-cluster" style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.08em' }}>
                AUTO TEST {autoTest.phaseIndex + 1}/{autoTest.totalPhases} · {autoTest.phaseTitle.toUpperCase()}
              </span>
              <div className="auto-hud-bar">
                <div style={{ width: `${autoTest.progressPct}%` }} />
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <button
              type="button"
              className="auto-hud-btn"
              title={autoTest.paused ? 'Resume Auto Mode' : 'Pause Auto Mode'}
              onClick={autoTest.paused ? autoTest.resume : autoTest.pause}
            >
              {autoTest.paused ? <Play size={12} /> : <Pause size={12} />}
            </button>
            <button
              type="button"
              className="auto-hud-btn danger"
              title="Stop Auto Mode & Reset"
              onClick={autoTest.stop}
            >
              <Square size={11} />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default App
