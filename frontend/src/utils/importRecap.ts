/** Pure logic of the post-import recap: what an import changed, session by session. */

/** A row of the session history route (`/db/session-history`). */
export interface SessionRow {
  room: string
  tournaments: number
  hands_played: number
  /** The result of the session, in euros. */
  profit: number
  /** What the chips the hero won were worth in expectation, in chips. */
  chip_ev: number
  /** The chips the hero won, in chips. */
  net_won: number
  /** What the chip EV of the session is worth, in euros. */
  ev_profit: number
  /** Start of the session, `YYYY-MM-DD HH:MM:SS`. */
  session_date: string
  /** End of the session, `YYYY-MM-DD HH:MM:SS`. */
  session_end: string
}

/** A file the import could not read. */
export interface ImportFailure {
  file: string
  error: string
}

/** What the import brought in, exactly as `import_hand_history` reports it. */
export interface ImportOutcome {
  /** Every hand of the files, for every player. */
  handsImported: number
  /** Hands that were already in the database. */
  handsSkipped: number
  /** The files inside the archives, not the archives themselves. */
  filesProcessed: number
  errors: ImportFailure[]
}

/** A session the import touched, with the figures the import brought to it. */
export interface RecapSession {
  room: string
  sessionDate: string
  sessionEnd: string
  /** The session did not exist before the import. */
  isNew: boolean
  /** The hands the import added to the session. */
  addedHands: number
  /** The hands of the session, once the import was written. */
  sessionHands: number
  /** The tournaments the import added to the session. */
  addedTournaments: number
  /** The tournaments of the session, once the import was written. */
  sessionTournaments: number
  /** The result in euros the import brought. */
  netProfit: number
  /** What the chip EV of those hands is worth in euros. */
  evProfit: number
  /** What the result holds over what the chip EV promised, in euros. */
  luck: number
  /** The chips the hero won, in chips. */
  netWon: number
  /** What those chips were worth in expectation, in chips. */
  chipEv: number
}

/** The sums of the per-session deltas. */
export interface RecapTotals {
  netProfit: number
  evProfit: number
  /** What the result holds over what the chip EV promised, in euros. */
  luck: number
  netWon: number
  chipEv: number
  tournaments: number
  heroHands: number
}

/** The recap of one import. */
export interface ImportRecap {
  outcome: ImportOutcome
  sessions: RecapSession[]
  totals: RecapTotals
}

/** How the recap reads: everything landed, some files failed, or nothing was new. */
export type RecapState = 'success' | 'warning' | 'empty'

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function toFailure(value: unknown): ImportFailure | null {
  if (!value || typeof value !== 'object') return null
  const { file, error } = value as { file?: unknown; error?: unknown }
  return { file: typeof file === 'string' ? file : '', error: typeof error === 'string' ? error : '' }
}

function toSessionRow(value: unknown): SessionRow | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Partial<SessionRow>
  if (typeof row.session_date !== 'string' || typeof row.session_end !== 'string') return null
  return {
    room: typeof row.room === 'string' ? row.room : '',
    tournaments: count(row.tournaments),
    hands_played: count(row.hands_played),
    profit: count(row.profit),
    chip_ev: count(row.chip_ev),
    net_won: count(row.net_won),
    ev_profit: count(row.ev_profit),
    session_date: row.session_date,
    session_end: row.session_end,
  }
}

/** Reads the outcome of an import out of the untyped command payload. */
export function readImportOutcome(payload: unknown): ImportOutcome {
  const data = (payload ?? {}) as Record<string, unknown>
  const errors = Array.isArray(data.errors) ? data.errors : []
  return {
    handsImported: count(data.handsImported),
    handsSkipped: count(data.handsSkipped),
    filesProcessed: count(data.filesProcessed),
    errors: errors.map(toFailure).filter((failure): failure is ImportFailure => failure !== null),
  }
}

/** Reads the rows of the session history route. */
export function readSessionRows(payload: unknown): SessionRow[] {
  if (!Array.isArray(payload)) return []
  return payload.map(toSessionRow).filter((row): row is SessionRow => row !== null)
}

/** How the recap reads, given what the import reported. */
export function recapState(outcome: ImportOutcome): RecapState {
  if (outcome.errors.length > 0) return 'warning'
  return outcome.handsImported > 0 ? 'success' : 'empty'
}

/** Two sessions share a moment when their time ranges touch. The timestamps are plain strings. */
function overlaps(a: SessionRow, b: SessionRow): boolean {
  return a.session_date <= b.session_end && b.session_date <= a.session_end
}

/**
 * What the import brought in, session by session: the sessions it created and the sessions it
 * grew.
 *
 * A session is matched to the ones it already covered, by the time they share: an import that
 * extends a session backwards, or that bridges two sessions into one, reads as a growth of the
 * sessions it swallowed. The import only adds hands, so it never splits a session.
 */
export function buildRecap(before: SessionRow[], after: SessionRow[], outcome: ImportOutcome): ImportRecap {
  const sessions: RecapSession[] = []
  const totals: RecapTotals = {
    netProfit: 0,
    evProfit: 0,
    luck: 0,
    netWon: 0,
    chipEv: 0,
    tournaments: 0,
    heroHands: 0,
  }

  for (const row of after) {
    const previous = before.filter((other) => other.room === row.room && overlaps(other, row))
    const sum = (pick: (session: SessionRow) => number) => previous.reduce((total, session) => total + pick(session), 0)

    const addedHands = row.hands_played - sum((session) => session.hands_played)
    if (addedHands <= 0) continue

    const netProfit = row.profit - sum((session) => session.profit)
    const evProfit = row.ev_profit - sum((session) => session.ev_profit)
    const session: RecapSession = {
      room: row.room,
      sessionDate: row.session_date,
      sessionEnd: row.session_end,
      isNew: previous.length === 0,
      addedHands,
      sessionHands: row.hands_played,
      addedTournaments: row.tournaments - sum((s) => s.tournaments),
      sessionTournaments: row.tournaments,
      netProfit,
      evProfit,
      luck: netProfit - evProfit,
      netWon: row.net_won - sum((s) => s.net_won),
      chipEv: row.chip_ev - sum((s) => s.chip_ev),
    }
    sessions.push(session)

    totals.netProfit += netProfit
    totals.evProfit += evProfit
    totals.netWon += session.netWon
    totals.chipEv += session.chipEv
    totals.tournaments += session.addedTournaments
    totals.heroHands += addedHands
  }

  totals.luck = totals.netProfit - totals.evProfit
  sessions.sort((a, b) => a.sessionDate.localeCompare(b.sessionDate))
  return { outcome, sessions, totals }
}
