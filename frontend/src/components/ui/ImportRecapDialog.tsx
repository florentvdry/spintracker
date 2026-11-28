import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Check, CircleAlert, Clock, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import clsx from 'clsx'
import RoomLogo, { roomName } from '@/components/common/RoomLogo'
import { recapState, type ImportRecap, type RecapSession } from '@/utils/importRecap'
import { formatDate, formatNumber, formatProfit, formatSignedNumber, formatTime } from '@/utils/formatters'

interface ImportRecapDialogProps {
  /** The recap to show; null keeps the dialog closed. */
  recap: ImportRecap | null
  onClose: () => void
  onViewHistory: () => void
}

/** What the import brought in: the counts, the result, and the sessions it touched. */
export default function ImportRecapDialog({ recap, onClose, onViewHistory }: ImportRecapDialogProps) {
  const { t } = useTranslation()

  useEffect(() => {
    if (!recap) return undefined
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [recap, onClose])

  if (!recap) return null

  const state = recapState(recap.outcome)
  const { outcome, totals } = recap
  const empty = state === 'empty'

  const title = t(`import_recap.title_${state}`)
  const subtitle = t(`import_recap.subtitle_${state}`, {
    files: formatNumber(outcome.filesProcessed),
    hands: formatNumber(outcome.handsImported),
    skipped: formatNumber(outcome.handsSkipped),
    errors: outcome.errors.length,
    count: outcome.errors.length,
  })

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        className="flex w-full max-w-[680px] flex-col overflow-hidden rounded-2xl border border-dark-200 bg-dark-400 shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-recap-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-dark-200 px-6 pb-4 pt-5">
          <div className="flex items-center gap-3">
            <span
              className={clsx(
                'flex h-[38px] w-[38px] flex-none items-center justify-center rounded-[11px] border',
                state === 'success' && 'border-profit-positive/25 bg-profit-positive/10 text-profit-positive',
                state === 'warning' && 'border-deviation/30 bg-deviation/10 text-deviation',
                state === 'empty' && 'border-gray-500/25 bg-gray-500/10 text-gray-300',
              )}
            >
              {state === 'success' && <Check className="h-5 w-5" strokeWidth={2.5} />}
              {state === 'warning' && <AlertTriangle className="h-5 w-5" strokeWidth={2.5} />}
              {state === 'empty' && <Clock className="h-5 w-5" strokeWidth={2.5} />}
            </span>
            <div>
              <h2 id="import-recap-title" className="text-[17px] font-semibold tracking-[-.01em] text-gray-100">
                {title}
              </h2>
              <p className="mt-0.5 text-[12.5px] text-gray-400">{subtitle}</p>
            </div>
          </div>
          <button
            className="-mr-2 -mt-1 flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 hover:bg-dark-300 hover:text-gray-100"
            aria-label={t('common.close')}
            onClick={onClose}
          >
            <X className="h-[18px] w-[18px]" />
          </button>
        </div>

        <div className="flex flex-col gap-[18px] overflow-y-auto px-6 py-5">
          <div className="overflow-hidden rounded-[10px] border border-dark-200 bg-dark-600">
            <div className="grid grid-cols-2 sm:grid-cols-4">
              <GlobalStat
                value={formatNumber(outcome.handsImported)}
                label={t('import_recap.stat_hands')}
                hint={t(empty ? 'import_recap.stat_hands_hint_none' : 'import_recap.stat_hands_hint_all')}
                tone={empty ? 'dim' : 'accent'}
              />
              <GlobalStat
                value={formatSignedNumber(totals.chipEv)}
                label={t('import_recap.stat_chip_ev')}
                hint={t('import_recap.stat_chip_ev_hint')}
                tone={empty ? 'dim' : 'plain'}
              />
              <GlobalStat
                value={formatProfit(totals.netProfit)}
                label={t('import_recap.stat_net_profit')}
                hint={t('import_recap.stat_net_profit_hint')}
                tone={empty ? 'dim' : tone(totals.netProfit)}
              />
              <GlobalStat
                value={formatProfit(totals.evProfit)}
                label={t('import_recap.stat_ev_profit')}
                hint={t('import_recap.stat_ev_profit_hint')}
                tone={empty ? 'dim' : tone(totals.evProfit)}
              />
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-dark-200 px-4 py-2.5 text-[11.5px] text-gray-400">
              <span>
                {t('import_recap.detail_luck')}{' '}
                <b className={clsx('font-mono font-medium', tone(totals.luck))}>{formatProfit(totals.luck)}</b>
              </span>
              <span className="text-dark-100">|</span>
              <span>
                {t('import_recap.detail_net_won')}{' '}
                <b className="font-mono font-medium text-gray-200">{formatSignedNumber(totals.netWon)}</b>{' '}
                {t('import_recap.detail_chips')}
              </span>
              <span className="text-dark-100">|</span>
              <span>
                <b className="font-mono font-medium text-gray-200">{formatNumber(totals.tournaments)}</b>{' '}
                {t('import_recap.detail_tournaments')}
              </span>
              <span className="text-dark-100">|</span>
              <span>
                <b className="font-mono font-medium text-gray-200">{formatNumber(totals.heroHands)}</b>{' '}
                {t('import_recap.detail_hero_hands')}
              </span>
            </div>
          </div>

          {recap.sessions.length > 0 && (
            <section>
              <div className="mb-2.5 flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-[.07em] text-gray-500">
                  {t('import_recap.sessions_title')}
                </span>
                <span className="rounded-full border border-dark-200 bg-dark-300 px-2 py-px font-mono text-[11px] text-gray-400">
                  {recap.sessions.length}
                </span>
              </div>
              <div className="overflow-hidden rounded-[10px] border border-dark-200">
                {recap.sessions.map((session) => (
                  <SessionRow key={`${session.room}-${session.sessionDate}`} session={session} />
                ))}
              </div>
            </section>
          )}

          {outcome.errors.length > 0 && (
            <div className="rounded-[10px] border border-profit-negative/25 bg-profit-negative/[0.08] p-[13px_15px]">
              <div className="flex items-center gap-2 text-[12.5px] font-semibold text-profit-negative">
                <CircleAlert className="h-[15px] w-[15px]" />
                {t('import_recap.errors_title', { count: outcome.errors.length })}
              </div>
              <ul className="mt-2.5 flex list-none flex-col gap-1.5">
                {outcome.errors.map((failure, index) => (
                  <li key={`${failure.file}-${index}`} className="flex items-baseline gap-2.5 text-[12px] text-gray-300">
                    <span className="max-w-[46%] truncate font-mono text-gray-100">{failure.file}</span>
                    <span className="text-gray-500">{failure.error}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {empty && (
            <p className="m-0 text-[11.5px] text-gray-600">
              {t('import_recap.empty_hint', {
                count: outcome.handsSkipped,
                hands: formatNumber(outcome.handsSkipped),
              })}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-dark-200 bg-dark-600 px-6 py-3.5">
          <span className="text-[11.5px] text-gray-600">{state === 'empty' ? '' : t(`import_recap.footer_${state}`)}</span>
          <div className="flex items-center gap-2.5">
            <button className="btn-secondary h-9" onClick={onViewHistory}>
              {t('import_recap.view_history')}
            </button>
            <button className="btn-primary h-9" onClick={onClose}>
              {t('import_recap.done')}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** The color of a figure that can go up or down. */
function tone(value: number): 'pos' | 'neg' | 'plain' {
  if (value > 0) return 'pos'
  if (value < 0) return 'neg'
  return 'plain'
}

function GlobalStat({
  value,
  label,
  hint,
  tone,
}: {
  value: string
  label: string
  hint: string
  tone: 'accent' | 'pos' | 'neg' | 'plain' | 'dim'
}) {
  return (
    <div className="border-b border-r border-dark-200 px-4 py-3.5 last:border-r-0 sm:border-b-0">
      <div
        className={clsx(
          'font-mono text-[21px] font-semibold leading-tight text-gray-100',
          tone === 'accent' && 'text-primary-400',
          tone === 'pos' && 'text-profit-positive',
          tone === 'neg' && 'text-profit-negative',
          tone === 'dim' && 'text-gray-500',
        )}
      >
        {value}
      </div>
      <div className="mt-1 text-[10.5px] font-semibold uppercase tracking-[.06em] text-gray-500">{label}</div>
      <div className="mt-0.5 text-[10.5px] text-gray-600">{hint}</div>
    </div>
  )
}

function SessionRow({ session }: { session: RecapSession }) {
  const { t } = useTranslation()

  return (
    <div className="border-t border-dark-200 bg-dark-400 px-4 pb-3.5 pt-3 first:border-t-0">
      <div className="flex items-center gap-3">
        <RoomLogo room={session.room} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-[13px] font-semibold text-gray-100">{roomName(session.room)}</span>
            {session.isNew ? (
              <span className="rounded-full bg-primary-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-primary-400">
                {t('import_recap.session_new')}
              </span>
            ) : (
              <span className="rounded-full bg-info/15 px-2 py-0.5 text-[10.5px] font-semibold text-info">
                {t('import_recap.session_added_hands', {
                  count: session.addedHands,
                  hands: formatNumber(session.addedHands),
                })}
              </span>
            )}
          </div>
          <div className="mt-0.5 text-[11.5px] text-gray-500">
            {formatDate(session.sessionDate, { format: 'date-only' })} · {formatTime(session.sessionDate)}→{formatTime(session.sessionEnd)}
          </div>
        </div>
        <div className="whitespace-nowrap text-[11.5px] text-gray-500">
          {t('import_recap.session_size', {
            hands: formatNumber(session.sessionHands),
            tournaments: formatNumber(session.sessionTournaments),
          })}
        </div>
      </div>

      <div className="mt-[11px] grid grid-cols-3 overflow-hidden rounded-lg border border-dark-200 bg-dark-600 sm:grid-cols-5">
        <SessionStat value={formatProfit(session.netProfit)} label={t('import_recap.stat_net_profit')} tone={tone(session.netProfit)} />
        <SessionStat value={formatProfit(session.evProfit)} label={t('import_recap.stat_ev_profit')} tone={tone(session.evProfit)} />
        <SessionStat value={formatProfit(session.luck)} label={t('import_recap.stat_luck')} tone={tone(session.luck)} />
        <SessionStat value={formatSignedNumber(session.chipEv)} label={t('import_recap.stat_chip_ev')} tone="plain" />
        <SessionStat value={formatSignedNumber(session.netWon)} label={t('import_recap.stat_net_won')} tone="plain" />
      </div>
    </div>
  )
}

function SessionStat({ value, label, tone }: { value: string; label: string; tone: 'pos' | 'neg' | 'plain' }) {
  return (
    <div className="border-b border-r border-dark-200 px-2.5 py-2 last:border-r-0 sm:border-b-0">
      <div
        className={clsx(
          'font-mono text-[12.5px] font-medium text-gray-100',
          tone === 'pos' && 'text-profit-positive',
          tone === 'neg' && 'text-profit-negative',
        )}
      >
        {value}
      </div>
      <div className="mt-0.5 text-[9.5px] font-semibold uppercase tracking-[.05em] text-gray-600">{label}</div>
    </div>
  )
}
