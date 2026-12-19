import React from 'react'

interface Props {
  rpm: number
  engineLoad: number
  torqueNm: number
  timedOut: boolean
  engineRunning: boolean
  leftIndicator?: boolean
  sweepOverride?: number
  peakFlash?: boolean
}

const CX = 200
const CY = 200
const START_ANGLE = -225
const END_ANGLE = 45
const TOTAL_SPAN = END_ANGLE - START_ANGLE
const MAX_RPM = 8000
const REDLINE = 6500
const SEGMENTS = 48

// Large left-side green -> yellow -> red animated wing (mirrors Speedometer's right side)
const WING_INNER_R = 198
const WING_OUTER_BASE_R = 222
const WING_OUTER_GROW = 18 // tapers dramatically wider as it climbs toward red
const WING_START_DEG = 122
const WING_END_DEG = 238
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
  const sweepOut = endDeg > startDeg ? 1 : 0
  const sweepIn = endDeg > startDeg ? 0 : 1
  return [
    `M ${sIn.x.toFixed(1)} ${sIn.y.toFixed(1)}`,
    `L ${sOut.x.toFixed(1)} ${sOut.y.toFixed(1)}`,
    `A ${rOut} ${rOut} 0 0 ${sweepOut} ${eOut.x.toFixed(1)} ${eOut.y.toFixed(1)}`,
    `L ${eIn.x.toFixed(1)} ${eIn.y.toFixed(1)}`,
    `A ${rIn} ${rIn} 0 0 ${sweepIn} ${sIn.x.toFixed(1)} ${sIn.y.toFixed(1)}`,
    'Z',
  ].join(' ')
}

export const TachometerGauge: React.FC<Props> = ({
  rpm,
  engineLoad,
  torqueNm,
  timedOut,
  engineRunning,
  leftIndicator = false,
  sweepOverride,
  peakFlash = false,
}) => {
  const isSweeping = sweepOverride !== undefined
  const clamped = isSweeping
    ? Math.max(0, Math.min(1, sweepOverride)) * MAX_RPM
    : timedOut
      ? 0
      : Math.max(0, Math.min(MAX_RPM, rpm))
  const ratio = clamped / MAX_RPM
  const activeSegments = Math.round(ratio * SEGMENTS)
  const inRedline = (!timedOut || isSweeping) && clamped >= REDLINE
  const isHigh = (!timedOut || isSweeping) && ratio >= 0.68
  const needleRotation = -135 + ratio * TOTAL_SPAN

  const activeWingSegs = (!isSweeping && timedOut) || ratio <= 0.005 ? 0 : Math.max(1, Math.round(ratio * WING_SEGMENTS))
  const topPeakPt = pointOnCircle(CX, CY, WING_OUTER_BASE_R + WING_OUTER_GROW * 0.5, WING_END_DEG + 4)

  const segEls = []
  for (let i = 0; i < SEGMENTS; i++) {
    const frac = i / (SEGMENTS - 1)
    const ang = START_ANGLE + frac * TOTAL_SPAN
    const rpmAt = frac * MAX_RPM
    const isLit = (isSweeping || !timedOut) && i < activeSegments
    const isRed = rpmAt >= REDLINE
    const outer = pointOnCircle(CX, CY, 166, ang)
    const inner = pointOnCircle(CX, CY, 144, ang)
    const stroke = isLit
      ? isRed || inRedline
        ? '#ff2e4c'
        : 'var(--accent)'
      : isRed
        ? 'rgba(255, 46, 76, 0.34)'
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
        filter={isLit ? 'url(#roundRpmGlow)' : undefined}
      />
    )
  }

  const wingStep = (WING_END_DEG - WING_START_DEG) / WING_SEGMENTS
  const wingBlockEls = []
  for (let i = 0; i < WING_SEGMENTS; i++) {
    const frac = i / (WING_SEGMENTS - 1)
    const a0 = WING_START_DEG + i * wingStep + WING_GAP_DEG / 2
    const a1 = WING_START_DEG + (i + 1) * wingStep - WING_GAP_DEG / 2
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
  for (let r = 0; r <= MAX_RPM; r += 1000) {
    const ang = START_ANGLE + (r / MAX_RPM) * TOTAL_SPAN
    const lp = pointOnCircle(CX, CY, 122, ang)
    const isRed = r >= REDLINE
    labelEls.push(
      <text
        key={`lbl-${r}`}
        x={lp.x}
        y={lp.y}
        fill={isRed ? '#ff4d67' : '#94a3b8'}
        fontSize="15"
        fontWeight="700"
        textAnchor="middle"
        dominantBaseline="central"
        className="font-cluster"
      >
        {r / 1000}
      </text>
    )
  }

  const bezelDots = [0, 60, 120, 180, 240, 300].map((deg) =>
    pointOnCircle(CX, CY, 184, deg)
  )

  return (
    <div className="gauge-shell">
      <svg viewBox="-68 -46 468 452" className="gauge-svg" role="img" aria-label="Round engine tachometer">
        <defs>
          <radialGradient id="roundRpmBg" cx="50%" cy="45%" r="55%">
            <stop offset="0%" stopColor="rgba(18, 28, 44, 0.96)" />
            <stop offset="65%" stopColor="rgba(8, 12, 20, 0.98)" />
            <stop offset="100%" stopColor="rgba(3, 5, 10, 1)" />
          </radialGradient>
          <filter id="roundRpmGlow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="3.4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="roundRpmSideGlow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <g>
          {/* Large left-side green -> yellow -> red blocks (no outer shade) */}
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
            stroke={inRedline ? 'rgba(255,46,76,0.75)' : 'var(--border-accent)'}
            strokeWidth="2.4"
          />
          <circle
            cx={CX}
            cy={CY}
            r={178}
            fill="url(#roundRpmBg)"
            stroke="rgba(148,163,184,0.24)"
            strokeWidth="1.2"
          />

          {bezelDots.map((pt, i) => (
            <circle
              key={`c-${i}`}
              cx={pt.x}
              cy={pt.y}
              r={3.2}
              fill={inRedline ? '#ff2e4c' : 'var(--accent)'}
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

          {/* Left turn indicator arrow (outside, above top of RPM circle) */}
          <path
            d={`M${CX - 20},${-18} L${CX - 3},${-31} L${CX - 3},${-23.5} L${CX + 18},${-23.5} L${CX + 18},${-12.5} L${CX - 3},${-12.5} L${CX - 3},${-5} Z`}
            fill={leftIndicator ? '#00ff88' : 'rgba(100, 116, 139, 0.28)'}
            stroke={leftIndicator ? '#00ff88' : 'rgba(148, 163, 184, 0.2)'}
            strokeWidth="1.3"
            strokeLinejoin="round"
            filter={leftIndicator ? 'url(#roundRpmSideGlow)' : undefined}
            aria-label="Left turn indicator"
          />

          <g
            className={isSweeping ? 'needle-smooth needle-sweep' : 'needle-smooth'}
            style={{ transform: `rotate(${needleRotation}deg)`, opacity: engineRunning || isSweeping ? 1 : 0.35 }}
          >
            <polygon
              points={`${CX - 3.2},${CY + 16} ${CX + 3.2},${CY + 16} ${CX + 1.1},${CY - 134} ${CX - 1.1},${CY - 134}`}
              fill={inRedline ? '#ff2e4c' : 'var(--accent)'}
              filter="url(#roundRpmGlow)"
            />
          </g>

          <circle
            cx={CX}
            cy={CY}
            r={68}
            fill="rgba(4, 7, 13, 0.94)"
            stroke={timedOut || inRedline ? '#ff2e4c' : 'var(--border-accent)'}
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
            fill={isSweeping ? (peakFlash || inRedline ? '#ff99a8' : '#f8fafc') : timedOut ? '#ff4d67' : inRedline ? '#ff99a8' : '#f8fafc'}
            fontSize="40"
            fontWeight="700"
            textAnchor="middle"
            dominantBaseline="central"
            className="font-cluster"
          >
            {!isSweeping && timedOut ? '----' : Math.round(clamped)}
          </text>
          <text
            x={CX}
            y={CY + 28}
            fill={inRedline ? '#ff4d67' : 'var(--accent)'}
            fontSize="10.5"
            fontWeight="700"
            letterSpacing="2.8"
            textAnchor="middle"
            className="font-cluster"
          >
            RPM x1
          </text>

          <text
            x={CX - 50}
            y="312"
            fill="#94a3b8"
            fontSize="11"
            textAnchor="middle"
            className="font-cluster"
          >
            {timedOut ? 'LD --%' : `LD ${Math.round(engineLoad)}%`}
          </text>
          <text
            x={CX + 50}
            y="312"
            fill="#94a3b8"
            fontSize="11"
            textAnchor="middle"
            className="font-cluster"
          >
            {timedOut ? '-- Nm' : `${Math.round(torqueNm)} Nm`}
          </text>

          <text
            x={CX}
            y="336"
            fill={timedOut ? '#ff4d67' : inRedline ? '#ff2e4c' : '#94a3b8'}
            fontSize="11"
            fontWeight="700"
            letterSpacing="2.4"
            textAnchor="middle"
            className="font-cluster"
          >
            {timedOut ? 'CAN 0x101 TIMEOUT' : inRedline ? 'REDLINE ALERT' : 'RPM // POWER'}
          </text>
        </g>
      </svg>
    </div>
  )
}
