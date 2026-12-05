import { describe, expect, it } from 'vitest'
import { actionBubbleLabel } from './replayerActionLabel'

const t = (key: string, options?: Record<string, unknown>) => (options ? `${key}(${String(options.amount)})` : key)
const chips = (value: number) => String(value)
const bigBlinds = (value: number) => `${(value / 20).toFixed(1)} BB`

describe('actionBubbleLabel', () => {
  it('leaves the player name out of the bubble', () => {
    const action = { type: 'Bet', amount: 30, description: 'shark187[Unibet_766972c10dc8b112] bets 30' }
    expect(actionBubbleLabel(action, chips, t)).toBe('replayer.bubble.bet_amount(30)')
  })

  it('converts the amount, not a digit of the player name, in big blinds', () => {
    const action = { type: 'Raise', amount: 60, description: 'shark187: raises 30 to 60' }
    expect(actionBubbleLabel(action, bigBlinds, t)).toBe('replayer.bubble.raise_amount(3.0 BB)')
  })

  it('shows no amount for a fold or a check', () => {
    expect(actionBubbleLabel({ type: 'Fold', amount: 0 }, chips, t)).toBe('replayer.bubble.fold')
    expect(actionBubbleLabel({ type: 'Check', amount: 0 }, chips, t)).toBe('replayer.bubble.check')
  })

  it('labels a showdown and a pot won', () => {
    expect(actionBubbleLabel({ type: 'ShowCards', description: 'Villain shows AhKd' }, chips, t)).toBe('replayer.bubble.show')
    expect(actionBubbleLabel({ type: 'CollectPot', amount: 120 }, chips, t)).toBe('replayer.bubble.win_amount(120)')
  })

  it('falls back to the plain label when an amount is missing', () => {
    expect(actionBubbleLabel({ type: 'AllIn', amount: 0 }, chips, t)).toBe('replayer.bubble.allin')
  })

  it('keeps the hand history line for an action it does not know', () => {
    expect(actionBubbleLabel({ type: 'Mystery', description: 'Villain does something' }, chips, t)).toBe('Villain does something')
    expect(actionBubbleLabel({ type: 'Mystery' }, chips, t)).toBeNull()
  })
})
