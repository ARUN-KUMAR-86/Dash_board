import React from 'react'
import { Check, KeyRound } from 'lucide-react'
import { StartupState } from '../hooks/useStartupSequence'

interface Props {
  startup: StartupState
  keyOff: boolean
}

const ECUS = ['ECM', 'TCM', 'BCM', 'ICM', 'BMS', 'ABS']

export const StartupOverlay: React.FC<Props> = ({ startup, keyOff }) => {
  if (keyOff && !startup.active) {
    return (
      <div className="startup-standby" aria-live="polite">
        <div className="standby-key-ring">
          <KeyRound size={24} />
        </div>
        <span className="standby-title font-cluster">IGNITION OFF</span>
        <span className="standby-sub">Insert &amp; turn key to start cluster</span>
      </div>
    )
  }

  if (!startup.active) return null

  const { phase, progress, ecuCheckCount } = startup
  const showCard = phase === 'wake' || phase === 'sweep-up' || phase === 'peak' || phase === 'sweep-down'
  const fadingOut = phase === 'sweep-down'

  const statusText =
    phase === 'wake'
      ? 'KEY DETECTED'
      : phase === 'sweep-up'
        ? 'ECU SELF-TEST'
        : phase === 'peak'
          ? 'SYSTEMS CHECK OK'
          : phase === 'sweep-down'
            ? 'READY TO DRIVE'
            : 'ONLINE'

  return (
    <div className={`startup-overlay phase-${phase}`} aria-hidden="true">
      {/* Expanding horizon energy line */}
      <div className="startup-horizon" />

      {/* Radial ignition shockwave pulse */}
      <div className="startup-shockwave" />

      {/* Top & bottom oval bezel sheen sweep on ready */}
      {phase === 'ready' && <div className="startup-ready-sheen" />}

      {/* Minimal translucent center emblem card */}
      {showCard && (
        <div className={`startup-center-badge ${fadingOut ? 'fade-out' : ''}`}>
          <div className="startup-key-emblem">
            <svg viewBox="0 0 88 88" className="startup-ring-svg">
              <circle
                cx="44"
                cy="44"
                r="38"
                fill="none"
                stroke="rgba(148,163,184,0.18)"
                strokeWidth="2.5"
              />
              <circle
                cx="44"
                cy="44"
                r="38"
                fill="none"
                stroke="var(--accent)"
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray="238.76"
                strokeDashoffset={Math.max(0, 238.76 * (1 - Math.min(1, progress * 1.45)))}
                className="startup-ring-progress"
              />
            </svg>
            <div className="startup-key-core">
              {phase === 'peak' || phase === 'sweep-down' ? (
                <Check size={22} strokeWidth={2.8} />
              ) : (
                <KeyRound size={22} />
              )}
            </div>
          </div>

          <div className="startup-brand font-cluster">APEX // CAN</div>
          <div className="startup-status font-cluster">{statusText}</div>

          <div className="startup-ecu-row">
            {ECUS.map((ecu, i) => (
              <span
                key={ecu}
                className={`startup-ecu-chip font-mono-can ${i < ecuCheckCount ? 'ok' : ''}`}
              >
                {ecu}
              </span>
            ))}
          </div>

          <div className="startup-progress-track">
            <div
              className="startup-progress-fill"
              style={{ width: `${Math.min(100, progress * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* Brief floating READY toast as cluster settles into live view */}
      {phase === 'ready' && (
        <div className="startup-ready-pill font-cluster">
          <span className="startup-ready-dot" />
          SYSTEM READY
        </div>
      )}
    </div>
  )
}
