import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { useShallow } from 'zustand/react/shallow'
import {
  DEFAULT_STAT_TOLERANCE,
  DEFAULT_STAT_TONE_COLORS,
  isHexColor,
  type StatTone,
  type StatToneColors,
  type StatToneOverride,
  type StatToneSettings,
} from '@/utils/statTone'

const MAX_TOLERANCE = 100

interface StatToneState {
  colors: StatToneColors
  tolerance: number
  overrides: Record<string, StatToneOverride>
  setColor: (tone: StatTone, color: string) => void
  setTolerance: (tolerance: number) => void
  setOverride: (key: string, override: StatToneOverride) => void
  clearOverride: (key: string) => void
  reset: () => void
}

const clampPercent = (value: number) => Math.min(MAX_TOLERANCE, Math.max(0, value))

/** Drops the fields that are not finite numbers, so a cleared input falls back to the default. */
function cleanOverride(override: StatToneOverride): StatToneOverride {
  const clean: StatToneOverride = {}
  if (Number.isFinite(override.target)) clean.target = clampPercent(Number(override.target))
  if (Number.isFinite(override.tolerance)) clean.tolerance = clampPercent(Number(override.tolerance))
  return clean
}

export const useStatToneStore = create<StatToneState>()(
  persist(
    (set) => ({
      colors: DEFAULT_STAT_TONE_COLORS,
      tolerance: DEFAULT_STAT_TOLERANCE,
      overrides: {},
      setColor: (tone, color) => {
        if (isHexColor(color)) set((s) => ({ colors: { ...s.colors, [tone]: color } }))
      },
      setTolerance: (tolerance) => {
        if (Number.isFinite(tolerance)) set({ tolerance: clampPercent(tolerance) })
      },
      setOverride: (key, override) =>
        set((s) => {
          const clean = cleanOverride(override)
          const overrides = { ...s.overrides }
          if (Object.keys(clean).length === 0) delete overrides[key]
          else overrides[key] = clean
          return { overrides }
        }),
      clearOverride: (key) =>
        set((s) => {
          const overrides = { ...s.overrides }
          delete overrides[key]
          return { overrides }
        }),
      reset: () => set({ colors: DEFAULT_STAT_TONE_COLORS, tolerance: DEFAULT_STAT_TOLERANCE, overrides: {} }),
    }),
    {
      name: 'spintracker-stat-tones',
      // Stored values can be stale or hand-edited: keep only what still validates.
      merge: (persisted, current) => {
        const stored = (persisted ?? {}) as Partial<StatToneState>
        const colors = { ...current.colors }
        for (const tone of Object.keys(colors) as StatTone[]) {
          const color = stored.colors?.[tone]
          if (isHexColor(color)) colors[tone] = color
        }
        const overrides: Record<string, StatToneOverride> = {}
        for (const [key, override] of Object.entries(stored.overrides ?? {})) {
          const clean = cleanOverride(override ?? {})
          if (Object.keys(clean).length > 0) overrides[key] = clean
        }
        const tolerance = Number.isFinite(stored.tolerance) ? clampPercent(Number(stored.tolerance)) : current.tolerance
        return { ...current, colors, overrides, tolerance }
      },
    },
  ),
)

/** What `hudTone` needs, as one stable object: a new one only when a threshold changes. */
export const useStatToneSettings = (): StatToneSettings =>
  useStatToneStore(useShallow((s) => ({ tolerance: s.tolerance, overrides: s.overrides })))
