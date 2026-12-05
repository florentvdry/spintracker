import { describe, expect, it } from 'vitest'
import { displayPlayerName, withoutRoomIds } from './playerName'

describe('displayPlayerName', () => {
  it('drops the Unibet id from the name', () => {
    expect(displayPlayerName('shark187[Unibet_766972c10dc8b112]')).toBe('shark187')
  })

  it('leaves names of other rooms untouched', () => {
    expect(displayPlayerName('Villain[42]')).toBe('Villain[42]')
    expect(displayPlayerName('Hero')).toBe('Hero')
  })

  it('keeps the full name when the id is all there is', () => {
    expect(displayPlayerName('[Unibet_abc123]')).toBe('[Unibet_abc123]')
  })

  it('returns an empty string for a missing name', () => {
    expect(displayPlayerName(undefined)).toBe('')
  })
})

describe('withoutRoomIds', () => {
  it('removes every Unibet id from a hand history line', () => {
    expect(withoutRoomIds('a[Unibet_1f]: raises 30 to 60, b[Unibet_2e] folds')).toBe('a: raises 30 to 60, b folds')
  })
})
