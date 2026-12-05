import { useEffect, useRef, useState } from 'react'
import { Settings } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import clsx from 'clsx'
import { useChartPrefsStore, type ChartXAxis } from '@/stores/chartPrefsStore'

const AXES: ChartXAxis[] = ['date', 'tournaments']

/** Gear under the results chart: display options that are set once, kept out of the toolbar. */
export default function ChartSettingsMenu() {
  const { t } = useTranslation()
  const xAxis = useChartPrefsStore((s) => s.xAxis)
  const setXAxis = useChartPrefsStore((s) => s.setXAxis)
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return undefined
    const close = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const escape = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  return (
    <div ref={root} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={t('charts.settings')}
        title={t('charts.settings')}
        className={clsx('p-1.5 rounded-md transition-colors', open ? 'text-gray-100 bg-dark-300' : 'text-gray-500 hover:text-gray-100')}
      >
        <Settings className="w-4 h-4" />
      </button>
      {open && (
        <div className="absolute right-0 bottom-full mb-2 z-30 w-56 rounded-lg border border-dark-200 bg-dark-600 p-3 shadow-xl">
          <p className="text-[11px] font-medium uppercase tracking-[.06em] text-gray-500 mb-2">{t('charts.axis.title')}</p>
          <div className="space-y-1">
            {AXES.map((axis) => (
              <label key={axis} className="flex items-center gap-2 cursor-pointer text-sm text-gray-200">
                <input
                  type="radio"
                  name="chart-x-axis"
                  checked={xAxis === axis}
                  onChange={() => setXAxis(axis)}
                  className="h-3.5 w-3.5 accent-primary-500"
                />
                {t(`charts.axis.${axis}`)}
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
