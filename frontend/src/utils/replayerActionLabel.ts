/** Translation key of each action shown in a seat bubble; amounts are only shown where they mean something. */
const ACTION_LABEL_KEYS: Record<string, { key: string; withAmount: boolean }> = {
  Fold: { key: 'replayer.bubble.fold', withAmount: false },
  Check: { key: 'replayer.bubble.check', withAmount: false },
  Call: { key: 'replayer.bubble.call', withAmount: true },
  Bet: { key: 'replayer.bubble.bet', withAmount: true },
  // A raise amount is the total the player raises to, as the backend reports it.
  Raise: { key: 'replayer.bubble.raise', withAmount: true },
  AllIn: { key: 'replayer.bubble.allin', withAmount: true },
  ShowCards: { key: 'replayer.bubble.show', withAmount: false },
  CollectPot: { key: 'replayer.bubble.win', withAmount: true },
}

type Translate = (key: string, options?: Record<string, unknown>) => string

/**
 * Short text of the bubble shown on a seat for its current action. The bubble already sits on
 * the player's seat, so the name is left out: on rooms that append an id to it, the raw hand
 * history line grew wide enough to hide the hero's cards.
 */
export function actionBubbleLabel(
  action: { type?: unknown; amount?: unknown; description?: unknown },
  formatAmount: (value: number) => string,
  t: Translate,
): string | null {
  const entry = ACTION_LABEL_KEYS[String(action.type)]
  if (!entry) return typeof action.description === 'string' && action.description ? action.description : null
  const amount = Number(action.amount)
  if (entry.withAmount && Number.isFinite(amount) && amount > 0) {
    return t(`${entry.key}_amount`, { amount: formatAmount(amount) })
  }
  return t(entry.key)
}
