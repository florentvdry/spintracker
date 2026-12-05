/** How a stat leans when it sits above its target: what "too high" means for it. */
export type StatToneMode = 'aggro' | 'passive' | 'neutral'

export type StatTone = 'aggro' | 'average' | 'passive'

export interface StatBaseline {
  target: number
  mode: StatToneMode
}

export interface StatToneOverride {
  target?: number
  tolerance?: number
}

export interface StatToneSettings {
  /** Distance to the target, in percentage points, still coloured as average. */
  tolerance: number
  overrides: Record<string, StatToneOverride>
}

export type StatToneColors = Record<StatTone, string>

/** Kept at the historical value so existing users see the same colours by default. */
export const DEFAULT_STAT_TOLERANCE = 5

/** Red, amber and green stay apart for the common colour-vision deficiencies too. */
export const DEFAULT_STAT_TONE_COLORS: StatToneColors = {
  aggro: '#f04438',
  average: '#f5a524',
  passive: '#3fd49a',
}

export const DEFAULT_STAT_TONE_SETTINGS: StatToneSettings = {
  tolerance: DEFAULT_STAT_TOLERANCE,
  overrides: {},
}

/** The target and tolerance a stat is judged against, the user's override first. */
export function effectiveBaseline(key: string, baseline: StatBaseline, settings: StatToneSettings) {
  const override = settings.overrides[key] ?? {}
  return {
    target: Number.isFinite(override.target) ? Number(override.target) : baseline.target,
    tolerance: Number.isFinite(override.tolerance) ? Number(override.tolerance) : settings.tolerance,
    mode: baseline.mode,
  }
}

/** The tone of a value compared with its baseline. */
export function statTone(value: number, key: string, baseline: StatBaseline, settings: StatToneSettings): StatTone {
  const { target, tolerance, mode } = effectiveBaseline(key, baseline, settings)
  const delta = value - target
  if (Math.abs(delta) <= tolerance || mode === 'neutral') return 'average'
  const above = delta > 0
  if (mode === 'passive') return above ? 'passive' : 'aggro'
  return above ? 'aggro' : 'passive'
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i

export const isHexColor = (value: unknown): value is string => typeof value === 'string' && HEX_COLOR.test(value)
