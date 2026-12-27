import { describe, expect, it } from 'bun:test'
import { persistWatchlist } from '../../src/lib/storage'

describe('watchlist storage', () => {
  it('persists current and legacy watchlists as JSON', () => {
    const values = new Map<string, string>()
    const storage = {
      setItem: (key: string, value: string) => values.set(key, value),
    }

    expect(persistWatchlist(storage, [4, 9], ['Old product'])).toBe(true)
    expect(values.get('worthly-watchlist')).toBe('[4,9]')
    expect(values.get('worthly-watchlist-legacy')).toBe('["Old product"]')
  })

  it('does not throw when browser storage is unavailable', () => {
    const storage = {
      setItem: () => {
        throw new Error('Storage quota exceeded')
      },
    }

    expect(() => persistWatchlist(storage, [4], [])).not.toThrow()
    expect(persistWatchlist(storage, [4], [])).toBe(false)
  })
})
