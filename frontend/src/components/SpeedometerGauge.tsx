import React from 'react'

interface Props {
  speedKmh: number
  speedWarning: boolean
  speedLimitKmh: number
  timedOut: boolean
  engineRunning: boolean
  rightIndicator?: boolean
  sweepOverride?: number
  peakFlash?: boolean
}

const CX = 200
const CY = 200
const START_ANGLE = -225
const END_ANGLE = 45
const TOTAL_SPAN = END_ANGLE - START_ANGLE
const MAX_SPEED = 240
const SEGMENTS = 48

// Large right-side green -> yellow -> red animated wing (mirrors Tachometer's left side)
const WING_INNER_R = 198
const WING_OUTER_BASE_R = 222
const WING_OUTER_GROW = 18 // tapers dramatically wider as it climbs toward red
const WING_START_DEG = 58
const WING_END_DEG = -58
const WING_SEGMENTS = 16
const WING_GAP_DEG = 1.8

function pointOnCircle(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  }
}

function greenToRed(t: number): string {
  const c = Math.max(0, Math.min(1, t))
  if (c < 0.5) {
    // Vivid emerald green (#00ff88) -> bright yellow (#ffd600)
    const k = c / 0.5
    const r = Math.round(0 + 255 * k)
    const g = Math.round(255 - 41 * k)
    const b = Math.round(136 * (1 - k))
    return `rgb(${r}, ${g}, ${b})`
  }
  // Bright yellow (#ffd600) -> fierce red (#ff1e38)
  const k = (c - 0.5) / 0.5
  const r = 255
  const g = Math.round(214 - 184 * k)
  const b = Math.round(56 * k)
  return `rgb(${r}, ${g}, ${b})`
}

function describeArcBlock(
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  startDeg: number,
  endDeg: number
): string {
  const sIn = pointOnCircle(cx, cy, rIn, startDeg)
  const sOut = pointOnCircle(cx, cy, rOut, startDeg)
  const eOut = pointOnCircle(cx, cy, rOut, endDeg)
  const eIn = pointOnCircle(cx, cy, rIn, endDeg)
  const sweepOut = endDeg < startDeg ? 0 : 1
  const sweepIn = endDeg < startDeg ? 1 : 0
  return [
    `M ${sIn.x.toFixed(1)} ${sIn.y.toFixed(1)}`,
    `L ${sOut.x.toFixed(1)} ${sOut.y.toFixed(1)}`,
    `A ${rOut} ${rOut} 0 0 ${sweepOut} ${eOut.x.toFixed(1)} ${eOut.y.toFixed(1)}`,
    `L ${eIn.x.toFixed(1)} ${eIn.y.toFixed(1)}`,
    `A ${rIn} ${rIn} 0 0 ${sweepIn} ${sIn.x.toFixed(1)} ${sIn.y.toFixed(1)}`,
    'Z',
  ].join(' ')
}

export const SpeedometerGauge: React.FC<Props> = ({
  speedKmh,
  speedWarning,
  speedLimitKmh,
  timedOut,
  engineRunning,
  rightIndicator = false,
  sweepOverride,
  peakFlash = false,
}) => {
  const isSweeping = sweepOverride !== undefined
  const clamped = isSweeping
    ? Math.max(0, Math.min(1, sweepOverride)) * MAX_SPEED
    : timedOut
      ? 0
      : Math.max(0, Math.min(MAX_SPEED, speedKmh))
  const ratio = clamped / MAX_SPEED
  const activeSegments = Math.round(ratio * SEGMENTS)
  const isHigh = (!timedOut || isSweeping) && (ratio >= 0.68 || speedWarning)
  const needleRotation = -135 + ratio * TOTAL_SPAN

  const activeWingSegs = (!isSweeping && timedOut) || ratio <= 0.005 ? 0 : Math.max(1, Math.round(ratio * WING_SEGMENTS))
  const topPeakPt = pointOnCircle(CX, CY, WING_OUTER_BASE_R + WING_OUTER_GROW * 0.5, WING_END_DEG - 4)

  const segEls = []
  for (let i = 0; i < SEGMENTS; i++) {
    const frac = i / (SEGMENTS - 1)
    const ang = START_ANGLE + frac * TOTAL_SPAN
    const speedAt = frac * MAX_SPEED
    const isLit = (isSweeping || !timedOut) && i < activeSegments
    const isOver = speedAt >= speedLimitKmh
    const outer = pointOnCircle(CX, CY, 166, ang)
    const inner = pointOnCircle(CX, CY, 144, ang)
    const stroke = isLit
      ? isOver || speedWarning
        ? '#ff2e4c'
        : 'var(--accent)'
      : isOver
        ? 'rgba(255, 46, 76, 0.28)'
        : 'rgba(148, 163, 184, 0.14)'
    segEls.push(
      <line
        key={`seg-${i}`}
        x1={inner.x}
        y1={inner.y}
        x2={outer.x}
        y2={outer.y}
        stroke={stroke}
        strokeWidth={isLit ? 5.2 : 3.6}
        strokeLinecap="round"
        filter={isLit ? 'url(#roundSpeedGlow)' : undefined}
      />
    )
  }

  const wingStep = (WING_END_DEG - WING_START_DEG) / WING_SEGMENTS
  const wingBlockEls = []
  for (let i = 0; i < WING_SEGMENTS; i++) {
    const frac = i / (WING_SEGMENTS - 1)
    const a0 = WING_START_DEG + i * wingStep - WING_GAP_DEG / 2
    const a1 = WING_START_DEG + (i + 1) * wingStep + WING_GAP_DEG / 2
    const rOut = WING_OUTER_BASE_R + WING_OUTER_GROW * frac
    const isLit = (isSweeping || !timedOut) && i < activeWingSegs
    const color = greenToRed(frac)
    wingBlockEls.push(
      <path
        key={`wing-${i}`}
        d={describeArcBlock(CX, CY, WING_INNER_R, rOut, a0, a1)}
        fill={isLit ? color : 'rgba(15, 23, 42, 0.85)'}
        stroke={color}
        strokeOpacity={isLit ? 1 : 0.24}
        strokeWidth={isLit ? 1 : 1.1}
        className={`side-wing-block ${isLit ? (isHigh ? 'lit high' : 'lit') : ''}`}
        style={isLit ? { animationDelay: `${(i * 0.045).toFixed(2)}s` } : undefined}
      />
    )
  }

  const labelEls = []
  for (let s = 0; s <= MAX_SPEED; s += 40) {
    const ang = START_ANGLE + (s / MAX_SPEED) * TOTAL_SPAN
    const lp = pointOnCircle(CX, CY, 122, ang)
    const overLimit = s >= speedLimitKmh
    labelEls.push(
      <text
        key={`lbl-${s}`}
        x={lp.x}
        y={lp.y}
        fill={overLimit ? '#ff4d67' : '#94a3b8'}
        fontSize="14"
        fontWeight="700"
        textAnchor="middle"
        dominantBaseline="central"
        className="font-cluster"
      >
        {s}
      </text>
    )
  }

  const bezelDots = [0, 60, 120, 180, 240, 300].map((deg) =>
    pointOnCircle(CX, CY, 184, deg)
  )

  return (
    <div className="gauge-shell">
      <svg viewBox="0 -46 468 452" className="gauge-svg" role="img" aria-label="Round vehicle speedometer">
        <defs>
          <radialGradient id="roundSpeedBg" cx="50%" cy="45%" r="55%">
            <stop offset="0%" stopColor="rgba(18, 28, 44, 0.96)" />
            <stop offset="65%" stopColor="rgba(8, 12, 20, 0.98)" />
            <stop offset="100%" stopColor="rgba(3, 5, 10, 1)" />
          </radialGradient>
          <filter id="roundSpeedGlow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="3.4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="roundSpeedSideGlow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <g>
          {/* Large right-side green -> yellow -> red blocks (no outer shade) */}
          {wingBlockEls}
          <circle
            cx={topPeakPt.x}
            cy={topPeakPt.y}
            r={5}
            fill={isHigh ? '#ff1e38' : 'rgba(255, 42, 68, 0.25)'}
          />

          <circle
            cx={CX}
            cy={CY}
            r={190}
            fill="none"
            stroke={speedWarning ? 'rgba(255,46,76,0.65)' : 'var(--border-accent)'}
            strokeWidth="2.4"
          />
          <circle
            cx={CX}
            cy={CY}
            r={178}
            fill="url(#roundSpeedBg)"
            stroke="rgba(148,163,184,0.24)"
            strokeWidth="1.2"
          />

          {bezelDots.map((pt, i) => (
            <circle
              key={`c-${i}`}
              cx={pt.x}
              cy={pt.y}
              r={3.2}
              fill={speedWarning ? '#ff2e4c' : 'var(--accent)'}
              opacity={0.78}
            />
          ))}

          <circle
            cx={CX}
            cy={CY}
            r={102}
            fill="none"
            stroke="rgba(148,163,184,0.14)"
            strokeWidth="1"
            strokeDasharray="6 4"
          />

          {segEls}
          {labelEls}

          {/* Right turn indicator arrow (outside, above top of Speed circle) */}
          <path
            d={`M${CX + 20},${-18} L${CX + 3},${-31} L${CX + 3},${-23.5} L${CX - 18},${-23.5} L${CX - 18},${-12.5} L${CX + 3},${-12.5} L${CX + 3},${-5} Z`}
            fill={rightIndicator ? '#00ff88' : 'rgba(100, 116, 139, 0.28)'}
            stroke={rightIndicator ? '#00ff88' : 'rgba(148, 163, 184, 0.2)'}
            strokeWidth="1.3"
            strokeLinejoin="round"
            filter={rightIndicator ? 'url(#roundSpeedSideGlow)' : undefined}
            aria-label="Right turn indicator"
          />

          <g
            className={isSweeping ? 'needle-smooth needle-sweep' : 'needle-smooth'}
            style={{ transform: `rotate(${needleRotation}deg)`, opacity: engineRunning || clamped > 0 || isSweeping ? 1 : 0.35 }}
          >
            <polygon
              points={`${CX - 3.2},${CY + 16} ${CX + 3.2},${CY + 16} ${CX + 1.1},${CY - 134} ${CX - 1.1},${CY - 134}`}
              fill={speedWarning ? '#ff2e4c' : 'var(--accent)'}
              filter="url(#roundSpeedGlow)"
            />
          </g>

          <circle
            cx={CX}
            cy={CY}
            r={68}
            fill="rgba(4, 7, 13, 0.94)"
            stroke={timedOut || speedWarning ? '#ff2e4c' : 'var(--border-accent)'}
            strokeWidth="2"
          />
          <circle
            cx={CX}
            cy={CY}
            r={61}
            fill="none"
            stroke="rgba(148,163,184,0.16)"
            strokeWidth="1"
          />

          <text
            x={CX}
            y={CY - 4}
            fill={isSweeping ? (peakFlash ? '#ff99a8' : '#f8fafc') : timedOut ? '#ff4d67' : speedWarning ? '#ff99a8' : '#f8fafc'}
            fontSize="48"
            fontWeight="700"
            textAnchor="middle"
            dominantBaseline="central"
            className="font-cluster"
          >
            {!isSweeping && timedOut ? '---' : Math.round(clamped)}
          </text>
          <text
            x={CX}
            y={CY + 30}
            fill="var(--accent)"
            fontSize="11"
            fontWeight="700"
            letterSpacing="3"
            textAnchor="middle"
            className="font-cluster"
          >
            KM/H
          </text>

          <text
            x={CX}
            y="332"
            fill={timedOut ? '#ff4d67' : speedWarning ? '#ff2e4c' : '#94a3b8'}
            fontSize="11"
            fontWeight="700"
            letterSpacing="2.4"
            textAnchor="middle"
            className="font-cluster"
          >
            {timedOut ? 'CAN 0x100 TIMEOUT' : speedWarning ? `LIMIT ${Math.round(speedLimitKmh)} EXCEEDED` : 'SPEED // VELOCITY'}
          </text>
        </g>
      </svg>
    </div>
  )
}
