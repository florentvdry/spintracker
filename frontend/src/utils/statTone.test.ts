import { describe, expect, it } from 'vitest'
import { DEFAULT_STAT_TONE_SETTINGS, effectiveBaseline, isHexColor, statTone, type StatToneSettings } from './statTone'

const aggroStat = { target: 20, mode: 'aggro' as const }
const passiveStat = { target: 40, mode: 'passive' as const }

describe('statTone', () => {
  it('colours a value within the tolerance as average', () => {
    expect(statTone(24, 'OR', aggroStat, DEFAULT_STAT_TONE_SETTINGS)).toBe('average')
    expect(statTone(15, 'OR', aggroStat, DEFAULT_STAT_TONE_SETTINGS)).toBe('average')
  })

  it('reads a high aggressive stat as aggro and a low one as passive', () => {
    expect(statTone(26, 'OR', aggroStat, DEFAULT_STAT_TONE_SETTINGS)).toBe('aggro')
    expect(statTone(14, 'OR', aggroStat, DEFAULT_STAT_TONE_SETTINGS)).toBe('passive')
  })

  it('reverses the reading for a passive stat', () => {
    expect(statTone(50, 'FvR', passiveStat, DEFAULT_STAT_TONE_SETTINGS)).toBe('passive')
    expect(statTone(30, 'FvR', passiveStat, DEFAULT_STAT_TONE_SETTINGS)).toBe('aggro')
  })

  it('never colours a neutral stat away from average', () => {
    expect(statTone(90, 'W$SD', { target: 50, mode: 'neutral' }, DEFAULT_STAT_TONE_SETTINGS)).toBe('average')
  })

  it('uses the global tolerance the user set', () => {
    const wide: StatToneSettings = { tolerance: 10, overrides: {} }
    expect(statTone(29, 'OR', aggroStat, wide)).toBe('average')
  })

  it('applies a per-stat override of target and tolerance', () => {
    const settings: StatToneSettings = { tolerance: 5, overrides: { OR: { target: 30, tolerance: 2 } } }
    expect(statTone(26, 'OR', aggroStat, settings)).toBe('passive')
    expect(statTone(31, 'OR', aggroStat, settings)).toBe('average')
    expect(statTone(26, 'VPIP', aggroStat, settings)).toBe('aggro')
  })
})

describe('effectiveBaseline', () => {
  it('keeps the default when an override field is missing', () => {
    const settings: StatToneSettings = { tolerance: 5, overrides: { OR: { tolerance: 3 } } }
    expect(effectiveBaseline('OR', aggroStat, settings)).toEqual({ target: 20, tolerance: 3, mode: 'aggro' })
  })
})

describe('isHexColor', () => {
  it('accepts only six-digit hex colours', () => {
    expect(isHexColor('#a1B2c3')).toBe(true)
    expect(isHexColor('#abc')).toBe(false)
    expect(isHexColor('red')).toBe(false)
  })
})
