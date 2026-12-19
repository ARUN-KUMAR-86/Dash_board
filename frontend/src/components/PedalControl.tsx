import React from 'react'

interface Props {
  id: string
  kind: 'throttle' | 'brake'
  label: string
  value: number
  onChange: (value: number) => void
  compact?: boolean
}

export const PedalControl: React.FC<Props> = ({
  id,
  kind,
  label,
  value,
  onChange,
  compact = false,
}) => {
  const pct = Math.max(0, Math.min(100, value))
  const isActive = pct > 0.5
  const isHigh = pct >= 70
  const isBrake = kind === 'brake'

  return (
    <div
      className={`pedal-ctrl ${kind} ${compact ? 'compact' : 'full'} ${isActive ? 'is-active' : ''} ${
        isHigh ? 'is-high' : ''
      }`}
      style={{ '--pedal-pct': `${pct}%` } as React.CSSProperties}
    >
      <div className="pedal-meta">
        <span className="pedal-icon-wrap" aria-hidden="true">
          <svg
            viewBox="0 0 28 28"
            className="pedal-svg"
          >
            {/* Pedal arm */}
            <path d="M9 3 L12 16" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" opacity="0.65" />
            {/* Pedal pad */}
            <rect
              x={isBrake ? 8 : 10}
              y="14"
              width={isBrake ? 14 : 11}
              height={isBrake ? 9 : 11}
              rx="3"
              fill="currentColor"
              opacity={isActive ? 1 : 0.65}
            />
            {/* Grip slots */}
            <line x1={isBrake ? 11 : 12.5} y1="17" x2={isBrake ? 19 : 18.5} y2="17" stroke="#05070c" strokeWidth="1.3" strokeLinecap="round" />
            <line x1={isBrake ? 11 : 12.5} y1="20" x2={isBrake ? 19 : 18.5} y2="20" stroke="#05070c" strokeWidth="1.3" strokeLinecap="round" />
          </svg>
        </span>
        <label htmlFor={id} className="pedal-label">
          {label}
        </label>
        {!compact && (
          <span className="pedal-value font-cluster">{Math.round(pct)}%</span>
        )}
      </div>

      <div className="pedal-track-wrap">
        <div className="pedal-track">
          <div
            className="pedal-fill"
            style={{ width: `${pct}%` }}
          />
          <div className="pedal-segments" aria-hidden="true" />
        </div>
        <input
          id={id}
          type="range"
          min={0}
          max={100}
          value={pct}
          className={`pedal-range ${kind}`}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label={label}
        />
      </div>

      {compact && (
        <span className="pedal-value font-cluster">{Math.round(pct)}%</span>
      )}
    </div>
  )
}
