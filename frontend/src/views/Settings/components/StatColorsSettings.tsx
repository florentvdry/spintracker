import { RotateCcw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import Card from '@/components/ui/Card'
import { useStatToneStore } from '@/stores/statToneStore'
import type { StatTone, StatToneOverride } from '@/utils/statTone'
import { hudBaselines } from '@/views/Stats/hudText'

const TONES: StatTone[] = ['aggro', 'average', 'passive']
const STAT_KEYS = Object.keys(hudBaselines)

/** An empty input means "use the default", not zero. */
const parseOptional = (raw: string): number | undefined => (raw.trim() === '' ? undefined : Number(raw))

export default function StatColorsSettings() {
  const { t } = useTranslation()
  const colors = useStatToneStore((s) => s.colors)
  const tolerance = useStatToneStore((s) => s.tolerance)
  const overrides = useStatToneStore((s) => s.overrides)
  const setColor = useStatToneStore((s) => s.setColor)
  const setTolerance = useStatToneStore((s) => s.setTolerance)
  const setOverride = useStatToneStore((s) => s.setOverride)
  const clearOverride = useStatToneStore((s) => s.clearOverride)
  const reset = useStatToneStore((s) => s.reset)

  const patchOverride = (key: string, change: StatToneOverride) => setOverride(key, { ...overrides[key], ...change })

  return (
    <div className="space-y-4">
      <Card title={t('settings.stat_colors.title')} subtitle={t('settings.stat_colors.subtitle')}>
        <div className="space-y-5">
          <div>
            <h3 className="text-sm font-medium text-gray-200 mb-3">{t('settings.stat_colors.colors_title')}</h3>
            <div className="flex flex-wrap gap-6">
              {TONES.map((tone) => (
                <label key={tone} className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="color"
                    value={colors[tone]}
                    onChange={(e) => setColor(tone, e.target.value)}
                    className="h-8 w-10 rounded border border-dark-200 bg-transparent cursor-pointer"
                  />
                  <span className="text-sm font-mono font-semibold" style={{ color: colors[tone] }}>
                    {t(`settings.stat_colors.tone.${tone}`)}
                  </span>
                </label>
              ))}
            </div>
            <p className="text-xs text-gray-500 mt-3">{t('settings.stat_colors.colors_help')}</p>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-sm text-gray-100">{t('settings.stat_colors.tolerance')}</span>
            <input
              type="number"
              min={0}
              max={100}
              step={0.5}
              value={tolerance}
              onChange={(e) => setTolerance(Number(e.target.value))}
              className="input w-24 font-mono text-right"
            />
            <span className="text-xs text-gray-500">{t('settings.stat_colors.tolerance_help')}</span>
          </div>

          <button onClick={reset} className="btn-secondary flex items-center gap-2">
            <RotateCcw className="w-4 h-4" />
            {t('settings.stat_colors.reset_all')}
          </button>
        </div>
      </Card>

      <Card title={t('settings.stat_colors.thresholds_title')} subtitle={t('settings.stat_colors.thresholds_help')}>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-gray-500">
              <th className="py-2 font-medium">{t('settings.stat_colors.column.stat')}</th>
              <th className="py-2 font-medium">{t('settings.stat_colors.column.reading')}</th>
              <th className="py-2 font-medium text-right">{t('settings.stat_colors.column.target')}</th>
              <th className="py-2 font-medium text-right">{t('settings.stat_colors.column.tolerance')}</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-dark-200">
            {STAT_KEYS.map((key) => {
              const baseline = hudBaselines[key]
              const override = overrides[key]
              return (
                <tr key={key}>
                  <td className="py-1.5 font-mono text-gray-100">{key}</td>
                  <td className="py-1.5 text-xs text-gray-400">{t(`settings.stat_colors.mode.${baseline.mode}`)}</td>
                  <td className="py-1.5 text-right">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      placeholder={String(baseline.target)}
                      value={override?.target ?? ''}
                      onChange={(e) => patchOverride(key, { target: parseOptional(e.target.value) })}
                      className="input w-20 py-1 font-mono text-right"
                    />
                  </td>
                  <td className="py-1.5 text-right">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      placeholder={String(tolerance)}
                      value={override?.tolerance ?? ''}
                      onChange={(e) => patchOverride(key, { tolerance: parseOptional(e.target.value) })}
                      className="input w-20 py-1 font-mono text-right"
                    />
                  </td>
                  <td className="py-1.5 text-right">
                    {override && (
                      <button
                        onClick={() => clearOverride(key)}
                        title={t('settings.stat_colors.reset_stat')}
                        aria-label={t('settings.stat_colors.reset_stat')}
                        className="p-1 text-gray-500 hover:text-gray-100"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Card>
    </div>
  )
}
