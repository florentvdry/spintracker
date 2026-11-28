import { describe, expect, it } from 'vitest'
import { buildRecap, readImportOutcome, readSessionRows, recapState, type SessionRow } from './importRecap'

function session(overrides: Partial<SessionRow> = {}): SessionRow {
  return {
    room: 'Winamax',
    tournaments: 2,
    hands_played: 10,
    profit: 20,
    chip_ev: 100,
    net_won: 120,
    ev_profit: 18,
    session_date: '2026-11-28 14:00:00',
    session_end: '2026-11-28 15:00:00',
    ...overrides,
  }
}

const outcome = { handsImported: 10, handsSkipped: 0, filesProcessed: 1, errors: [] }

describe('readImportOutcome', () => {
  it('reads the counts of the import', () => {
    expect(readImportOutcome({ handsImported: 1284, handsSkipped: 56, filesProcessed: 3, errors: [] })).toEqual({
      handsImported: 1284,
      handsSkipped: 56,
      filesProcessed: 3,
      errors: [],
    })
  })

  it('reads the files that failed', () => {
    const result = readImportOutcome({ handsImported: 1, errors: [{ file: 'a.zip', error: 'Archive could not be opened' }] })
    expect(result.errors).toEqual([{ file: 'a.zip', error: 'Archive could not be opened' }])
  })

  it('falls back to zero on a payload that says nothing', () => {
    expect(readImportOutcome(undefined)).toEqual({ handsImported: 0, handsSkipped: 0, filesProcessed: 0, errors: [] })
  })
})

describe('readSessionRows', () => {
  it('drops the rows that are not sessions', () => {
    expect(readSessionRows([{ session_date: 'x', session_end: 'y' }, { room: 'Winamax' }])).toHaveLength(1)
  })

  it('is empty when the route has no array', () => {
    expect(readSessionRows(null)).toEqual([])
  })
})

describe('recapState', () => {
  it('reads as a success when hands landed', () => {
    expect(recapState({ ...outcome, handsImported: 5 })).toBe('success')
  })

  it('reads as a warning when a file failed', () => {
    expect(recapState({ ...outcome, errors: [{ file: 'a.zip', error: 'broken' }] })).toBe('warning')
  })

  it('reads as empty when every hand was already there', () => {
    expect(recapState({ ...outcome, handsImported: 0 })).toBe('empty')
  })
})

describe('buildRecap', () => {
  it('lists a session the import created, with the whole session', () => {
    const created = session()
    const recap = buildRecap([], [created], outcome)

    expect(recap.sessions).toHaveLength(1)
    expect(recap.sessions[0].isNew).toBe(true)
    expect(recap.sessions[0].addedHands).toBe(10)
    expect(recap.sessions[0].sessionHands).toBe(10)
    expect(recap.sessions[0].addedTournaments).toBe(2)
    expect(recap.sessions[0].sessionTournaments).toBe(2)
    expect(recap.sessions[0].luck).toBe(2)
    expect(recap.totals).toEqual({
      netProfit: 20,
      evProfit: 18,
      luck: 2,
      netWon: 120,
      chipEv: 100,
      tournaments: 2,
      heroHands: 10,
    })
  })

  it('lists a session the import grew, with only what it added', () => {
    const before = session()
    const after = session({ hands_played: 14, tournaments: 3, profit: 32, chip_ev: 180, net_won: 160, ev_profit: 27 })
    const recap = buildRecap([before], [after], outcome)

    expect(recap.sessions[0].isNew).toBe(false)
    expect(recap.sessions[0].addedHands).toBe(4)
    expect(recap.sessions[0].sessionHands).toBe(14)
    expect(recap.sessions[0].addedTournaments).toBe(1)
    expect(recap.sessions[0].sessionTournaments).toBe(3)
    expect(recap.sessions[0].netProfit).toBe(12)
    expect(recap.sessions[0].evProfit).toBe(9)
    expect(recap.sessions[0].luck).toBe(3)
    expect(recap.sessions[0].netWon).toBe(40)
    expect(recap.sessions[0].chipEv).toBe(80)
    expect(recap.totals.luck).toBe(3)
  })

  it('leaves a session the import did not touch alone', () => {
    const recap = buildRecap([session()], [session()], outcome)
    expect(recap.sessions).toEqual([])
  })

  it('reads a session the import extended backwards as a growth', () => {
    const before = session({ session_date: '2026-11-28 14:00:00', session_end: '2026-11-28 15:00:00' })
    const after = session({ hands_played: 12, session_date: '2026-11-28 13:30:00', session_end: '2026-11-28 15:00:00' })
    const recap = buildRecap([before], [after], outcome)

    expect(recap.sessions[0].isNew).toBe(false)
    expect(recap.sessions[0].addedHands).toBe(2)
  })

  it('reads two sessions the import bridged as one growth of both', () => {
    const first = session({ session_date: '2026-11-28 10:00:00', session_end: '2026-11-28 11:00:00' })
    const second = session({ session_date: '2026-11-28 13:00:00', session_end: '2026-11-28 14:00:00' })
    const merged = session({ hands_played: 30, tournaments: 5, session_date: '2026-11-28 10:00:00', session_end: '2026-11-28 14:00:00' })
    const recap = buildRecap([first, second], [merged], outcome)

    expect(recap.sessions).toHaveLength(1)
    expect(recap.sessions[0].isNew).toBe(false)
    expect(recap.sessions[0].addedHands).toBe(10)
    expect(recap.sessions[0].addedTournaments).toBe(1)
  })

  it('keeps the sessions of another room apart', () => {
    const before = session({ room: 'Unibet' })
    const after = session({ room: 'Winamax' })
    const recap = buildRecap([before], [after], outcome)

    expect(recap.sessions[0].isNew).toBe(true)
  })

  it('sorts the sessions by the time they were played', () => {
    const later = session({ session_date: '2026-11-28 20:00:00', session_end: '2026-11-28 21:00:00' })
    const earlier = session({ session_date: '2026-11-28 14:00:00', session_end: '2026-11-28 15:00:00' })
    const recap = buildRecap([], [later, earlier], outcome)

    expect(recap.sessions.map((s) => s.sessionDate)).toEqual(['2026-11-28 14:00:00', '2026-11-28 20:00:00'])
  })

  it('sums the sessions it touched', () => {
    const winamax = session({ hands_played: 10, profit: 20, ev_profit: 18 })
    const unibet = session({
      room: 'Unibet',
      hands_played: 5,
      tournaments: 1,
      profit: -4,
      chip_ev: -20,
      net_won: -30,
      ev_profit: -2,
      session_date: '2026-11-28 20:00:00',
      session_end: '2026-11-28 21:00:00',
    })
    const recap = buildRecap([], [winamax, unibet], outcome)

    expect(recap.totals.netProfit).toBe(16)
    expect(recap.totals.evProfit).toBe(16)
    expect(recap.totals.luck).toBe(0)
    expect(recap.totals.heroHands).toBe(15)
    expect(recap.totals.tournaments).toBe(3)
  })
})
