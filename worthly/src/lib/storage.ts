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


const RECENTLY_VIEWED_KEY = 'worthly-recently-viewed'
const MAX_RECENTLY_VIEWED = 8

export function parseRecentlyViewed(value: string | null): number[] {
  if (!value) return []
  try {
    const parsed: unknown = JSON.parse(value)
    if (!Array.isArray(parsed)) return []
    return Array.from(new Set(parsed.filter(
      (id): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0,
    ))).slice(0, MAX_RECENTLY_VIEWED)
  } catch {
    return []
  }
}

export function addRecentlyViewedProduct(ids: readonly number[], productId: number): number[] {
  if (!Number.isSafeInteger(productId) || productId <= 0) return [...ids].slice(0, MAX_RECENTLY_VIEWED)
  return [productId, ...ids.filter((id) => id !== productId)].slice(0, MAX_RECENTLY_VIEWED)
}

export function readRecentlyViewed(storage: Pick<Storage, 'getItem'>): number[] {
  try {
    return parseRecentlyViewed(storage.getItem(RECENTLY_VIEWED_KEY))
  } catch {
    return []
  }
}

export function persistRecentlyViewed(storage: KeyValueStorage, ids: readonly number[]): boolean {
  try {
    storage.setItem(RECENTLY_VIEWED_KEY, JSON.stringify(ids.slice(0, MAX_RECENTLY_VIEWED)))
    return true
  } catch {
    return false
  }
}
