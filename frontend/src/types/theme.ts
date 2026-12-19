export type DashboardThemeId = 'primary' | 'stealth' | 'crimson' | 'gold'

export interface DashboardThemeOption {
  id: DashboardThemeId
  name: string
  subtitle: string
  swatches: [string, string, string]
}

export const DASHBOARD_THEMES: DashboardThemeOption[] = [
  {
    id: 'primary',
    name: 'Primary',
    subtitle: 'Original Electric Cyan',
    swatches: ['#050609', '#0e1828', '#00f0ff'],
  },
  {
    id: 'stealth',
    name: 'Black & Grey',
    subtitle: 'Matte Charcoal & Titanium',
    swatches: ['#050506', '#272a30', '#c8ccd4'],
  },
  {
    id: 'crimson',
    name: 'Carbon & Crimson',
    subtitle: 'Track Black & Racing Red',
    swatches: ['#080506', '#241316', '#ff3b4e'],
  },
  {
    id: 'gold',
    name: 'Obsidian & Gold',
    subtitle: 'Night Black & Champagne',
    swatches: ['#080705', '#261f12', '#f0b940'],
  },
]

export const THEME_STORAGE_KEY = 'apex-can-dashboard-theme'

export function loadSavedTheme(): DashboardThemeId {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (raw === 'primary' || raw === 'stealth' || raw === 'crimson' || raw === 'gold') {
      return raw
    }
  } catch {
    // ignore storage errors
  }
  return 'primary'
}
