export type KeyValueStorage = Pick<Storage, 'setItem'>

export function persistWatchlist(
  storage: KeyValueStorage,
  watchlist: readonly number[],
  legacyWatchlist: readonly string[],
): boolean {
  try {
    storage.setItem('worthly-watchlist', JSON.stringify(watchlist))
    storage.setItem('worthly-watchlist-legacy', JSON.stringify(legacyWatchlist))
    return true
  } catch {
    // Storage can be unavailable or full; the in-memory watchlist still works.
    return false
  }
}
