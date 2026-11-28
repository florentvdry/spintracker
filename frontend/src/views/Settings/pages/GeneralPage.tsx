import { Globe, Percent } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import clsx from 'clsx'
import { setLanguage } from '@/i18n'
import Card from '@/components/ui/Card'
import SettingRow from '@/views/Settings/components/SettingRow'

export default function GeneralPage({
  rakeback,
  onSaveRakeback,
}: {
  rakeback: number | null
  onSaveRakeback: (value: number) => void
}) {
  const { t, i18n } = useTranslation()
  const [localRakeback, setLocalRakeback] = useState(rakeback ?? 0)

  const languageButton = (code: string, label: string) => (
    <button
      onClick={() => setLanguage(code)}
      className={clsx('segmented-item', i18n.language.startsWith(code) && 'active')}
    >
      {label}
    </button>
  )

  return (
    <Card title={t('settings.general.title')}>
      <SettingRow icon={Globe} title={t('settings.general.language')} description={t('settings.general.language_desc')}>
        <div className="segmented">
          {languageButton('en', 'English')}
          {languageButton('fr', 'Français')}
        </div>
      </SettingRow>
      <SettingRow icon={Percent} title={t('settings.rakeback.title')} description={t('settings.rakeback.desc')}>
        <div className="flex items-center gap-2">
          <input
            type="number"
            min={0}
            max={100}
            step={1}
            value={localRakeback}
            onChange={(e) => setLocalRakeback(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
            onBlur={() => void onSaveRakeback(localRakeback)}
            className="input w-20 font-mono text-right"
          />
          <span className="text-xs text-gray-500">%</span>
        </div>
      </SettingRow>
    </Card>
  )
}
