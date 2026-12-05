/**
 * Unibet writes every player as `name[Unibet_<hex id>]` in its hand histories. The full string stays
 * the player's identity (storage, aliases, filters); only what is shown drops the id, which the room
 * client itself never displays.
 */
const ROOM_ID_SUFFIX = /\[Unibet_[0-9a-f]+\]/gi

/** The name as the room client shows it; the full name when nothing would be left. */
export function displayPlayerName(name: unknown): string {
  const full = typeof name === 'string' ? name : ''
  const short = full.replace(ROOM_ID_SUFFIX, '').trim()
  return short || full
}

/** A hand-history line with every player's room id removed. */
export function withoutRoomIds(text: unknown): string {
  return typeof text === 'string' ? text.replace(ROOM_ID_SUFFIX, '') : ''
}
