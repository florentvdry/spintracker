import { create } from 'zustand'
import { persist } from 'zustand/middleware'

/** What the results chart puts along its horizontal axis: each hand by date, or each tournament by number. */
export type ChartXAxis = 'date' | 'tournaments'

interface ChartPrefsState {
  xAxis: ChartXAxis
  setXAxis: (xAxis: ChartXAxis) => void
}

export const useChartPrefsStore = create<ChartPrefsState>()(
  persist(
    (set) => ({
      xAxis: 'date',
      setXAxis: (xAxis) => set({ xAxis }),
    }),
    {
      name: 'spintracker-chart-prefs',
      merge: (persisted, current) => {
        const stored = (persisted ?? {}) as Partial<ChartPrefsState>
        return { ...current, xAxis: stored.xAxis === 'tournaments' ? 'tournaments' : 'date' }
      },
    },
  ),
)
