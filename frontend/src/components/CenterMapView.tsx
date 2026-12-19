import React from 'react'
import { MapPin, Navigation } from 'lucide-react'
import { buildGoogleMapEmbedUrl } from '../types/map'

interface Props {
  query: string
  visible: boolean
  gearLabel: string
  steeringAngleDeg: number
  speedKmh: number
  timedOut: boolean
}

export const CenterMapView: React.FC<Props> = ({
  query,
  visible,
  gearLabel,
  steeringAngleDeg,
  speedKmh,
  timedOut,
}) => {
  const url = buildGoogleMapEmbedUrl(query)
  const headingTilt = Math.max(-28, Math.min(28, steeringAngleDeg * 0.12))

  return (
    <div
      className={`center-map-layer ${visible ? 'visible' : 'hidden'}`}
      aria-hidden={!visible}
    >
      <iframe
        key={url}
        src={url}
        title="Cluster Google Map Navigation"
        className="center-map-iframe"
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
      />

      {/* Soft dark vignette so map blends seamlessly inside the oval pod */}
      <div className="center-map-vignette" />

      {/* Top micro pill: active gear + location */}
      <div className="center-map-top-pill font-cluster">
        <span className="center-map-gear">{timedOut ? '-' : gearLabel}</span>
        <span className="center-map-loc">
          <MapPin size={10} />
          <span>{query || 'Map'}</span>
        </span>
      </div>

      {/* Subtle center navigation arrow that responds to steering angle */}
      <div
        className="center-map-arrow"
        style={{ transform: `translate(-50%, -50%) rotate(${headingTilt}deg)` }}
        aria-hidden="true"
      >
        <Navigation size={18} strokeWidth={2.5} fill="var(--accent)" color="#05070d" />
      </div>

      {/* Bottom compact speed/nav chip */}
      <div className="center-map-bottom-pill font-cluster">
        <span className="center-map-nav-dot" />
        <span>NAV LIVE · {Math.round(speedKmh)} km/h</span>
      </div>
    </div>
  )
}
