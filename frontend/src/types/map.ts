export interface ClusterMapConfig {
  enabled: boolean
  query: string
}

export const MAP_STORAGE_KEY = 'apex-can-cluster-map-config'

export const DEFAULT_MAP_CONFIG: ClusterMapConfig = {
  enabled: false,
  query: 'Bengaluru',
}

export const MAP_PRESETS = [
  { label: 'Bengaluru', query: 'Bengaluru' },
  { label: 'Chennai', query: 'Chennai' },
  { label: 'Mumbai', query: 'Mumbai' },
  { label: 'Tokyo', query: 'Tokyo' },
  { label: 'Munich', query: 'Munich' },
]

export function loadSavedMapConfig(): ClusterMapConfig {
  try {
    const raw = window.localStorage.getItem(MAP_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ClusterMapConfig>
      return {
        enabled: Boolean(parsed.enabled),
        query: typeof parsed.query === 'string' && parsed.query.trim() ? parsed.query.trim() : 'Bengaluru',
      }
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_MAP_CONFIG
}

export function saveMapConfig(cfg: ClusterMapConfig): void {
  try {
    window.localStorage.setItem(MAP_STORAGE_KEY, JSON.stringify(cfg))
  } catch {
    // ignore storage errors
  }
}

export function buildGoogleMapEmbedUrl(query: string): string {
  const q = encodeURIComponent(query.trim() || 'Bengaluru')
  return `https://maps.google.com/maps?q=${q}&t=m&z=15&ie=UTF8&iwloc=&output=embed`
}
