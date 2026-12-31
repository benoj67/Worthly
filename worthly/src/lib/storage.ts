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
    return Array.from(
      new Set(
        parsed.filter(
          (id): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0,
        ),
      ),
    ).slice(0, MAX_RECENTLY_VIEWED)
  } catch {
    return []
  }
}

export function addRecentlyViewedProduct(ids: readonly number[], productId: number): number[] {
  if (!Number.isSafeInteger(productId) || productId <= 0)
    return [...ids].slice(0, MAX_RECENTLY_VIEWED)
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

const RECENT_SEARCHES_KEY = 'worthly-recent-searches'
const MAX_RECENT_SEARCHES = 6

export function parseRecentSearches(value: string | null): string[] {
  if (!value) return []
  try {
    const parsed: unknown = JSON.parse(value)
    if (!Array.isArray(parsed)) return []
    const searches = parsed.filter(
      (query): query is string => typeof query === 'string' && query.trim().length > 0,
    )
    return Array.from(new Set(searches.map((query) => query.trim()))).slice(0, MAX_RECENT_SEARCHES)
  } catch {
    return []
  }
}

export function addRecentSearch(searches: readonly string[], query: string): string[] {
  const normalized = query.trim()
  if (!normalized) return [...searches].slice(0, MAX_RECENT_SEARCHES)
  return [
    normalized,
    ...searches.filter((item) => item.toLocaleLowerCase() !== normalized.toLocaleLowerCase()),
  ].slice(0, MAX_RECENT_SEARCHES)
}

export function readRecentSearches(storage: Pick<Storage, 'getItem'>): string[] {
  try {
    return parseRecentSearches(storage.getItem(RECENT_SEARCHES_KEY))
  } catch {
    return []
  }
}

export function persistRecentSearches(
  storage: KeyValueStorage,
  searches: readonly string[],
): boolean {
  try {
    storage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(searches.slice(0, MAX_RECENT_SEARCHES)))
    return true
  } catch {
    return false
  }
}
