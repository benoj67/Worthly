import { describe, expect, it } from 'bun:test'
import {
  addRecentSearch,
  addRecentlyViewedProduct,
  persistRecentSearches,
  persistRecentlyViewed,
  persistWatchlist,
  readRecentSearches,
  readRecentlyViewed,
} from '../../src/lib/storage'
import { parsePriceAlerts, persistPriceAlerts, readPriceAlerts } from '../../src/lib/priceAlerts'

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

describe('price alert storage', () => {
  it('loads valid targets and ignores malformed or unsafe entries', () => {
    expect(parsePriceAlerts('{invalid json')).toEqual([])
    expect(
      parsePriceAlerts(
        JSON.stringify({ productId: null, productName: 'Headphones', targetPrice: 50 }),
      ),
    ).toEqual([])
    expect(
      parsePriceAlerts(
        JSON.stringify([
          { productId: null, productName: 'Headphones', targetPrice: 50 },
          { productName: ' ', targetPrice: 20 },
          { productName: 'Keyboard', targetPrice: null },
          { productName: 'Mouse', targetPrice: -1 },
          null,
          { productId: null, productName: 'Laptop', targetPrice: 900 },
          { productId: 'invalid', productName: 'Tablet', targetPrice: 300 },
        ]),
      ),
    ).toEqual([
      { productId: null, productName: 'Headphones', targetPrice: 50 },
      { productId: null, productName: 'Laptop', targetPrice: 900 },
    ])
  })

  it('preserves distinct products that share the same display name', () => {
    const saved = JSON.stringify([
      { productId: 11, productName: 'Headphones', targetPrice: 75 },
      { productId: 12, productName: 'Headphones', targetPrice: 60 },
    ])

    expect(parsePriceAlerts(saved)).toEqual([
      { productId: 11, productName: 'Headphones', targetPrice: 75 },
      { productId: 12, productName: 'Headphones', targetPrice: 60 },
    ])
  })

  it('keeps the newest duplicate target and safely handles unavailable storage', () => {
    const values = new Map<string, string>()
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    }
    const targets = [
      { productId: 11, productName: 'Headphones', targetPrice: 75 },
      { productId: 11, productName: 'Headphones', targetPrice: 60 },
    ]

    expect(parsePriceAlerts(JSON.stringify(targets))).toEqual([targets[1]])
    expect(persistPriceAlerts(storage, [targets[1]])).toBe(true)
    expect(readPriceAlerts(storage)).toEqual([targets[1]])
    expect(
      readPriceAlerts({
        getItem: () => {
          throw new Error('Storage blocked')
        },
      }),
    ).toEqual([])
    expect(
      persistPriceAlerts(
        {
          setItem: () => {
            throw new Error('Storage full')
          },
        },
        targets,
      ),
    ).toBe(false)
  })
})

describe('recently viewed product storage', () => {
  it('parses valid positive product IDs and removes duplicates', () => {
    expect(readRecentlyViewed({ getItem: () => '[3,2,3,0,-1,"4",5]' })).toEqual([3, 2, 5])
    expect(readRecentlyViewed({ getItem: () => '{bad json' })).toEqual([])
    expect(readRecentlyViewed({ getItem: () => 'null' })).toEqual([])
  })

  it('moves a viewed product to the front without duplicates', () => {
    expect(addRecentlyViewedProduct([2, 3, 4], 3)).toEqual([3, 2, 4])
    expect(addRecentlyViewedProduct([2, 3], 5)).toEqual([5, 2, 3])
    expect(addRecentlyViewedProduct([2, 3], -1)).toEqual([2, 3])
  })

  it('persists and safely reads recent product IDs', () => {
    const values = new Map<string, string>()
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    }
    const ids = addRecentlyViewedProduct([2], 7)
    expect(persistRecentlyViewed(storage, ids)).toBe(true)
    expect(readRecentlyViewed(storage)).toEqual([7, 2])
    expect(
      readRecentlyViewed({
        getItem: () => {
          throw new Error('Storage blocked')
        },
      }),
    ).toEqual([])
    expect(
      persistRecentlyViewed(
        {
          setItem: () => {
            throw new Error('Storage blocked')
          },
        },
        ids,
      ),
    ).toBe(false)
  })
})

describe('recent search storage', () => {
  it('normalizes, deduplicates, and limits stored searches', () => {
    expect(
      readRecentSearches({
        getItem: () => JSON.stringify([' RTX 5070 ', 'iPhone 16', 'RTX 5070', '', 4]),
      }),
    ).toEqual(['RTX 5070', 'iPhone 16'])
    expect(readRecentSearches({ getItem: () => '{invalid json' })).toEqual([])
  })

  it('moves a repeated query to the front without case-sensitive duplicates', () => {
    expect(addRecentSearch(['iPhone 16', 'RTX 5070'], ' iphone 16 ')).toEqual([
      'iphone 16',
      'RTX 5070',
    ])
    expect(addRecentSearch(['one', 'two'], 'three')).toEqual(['three', 'one', 'two'])
    expect(addRecentSearch(['one'], '   ')).toEqual(['one'])
  })

  it('persists and safely reads recent searches', () => {
    const values = new Map<string, string>()
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    }
    expect(persistRecentSearches(storage, ['RTX 5070'])).toBe(true)
    expect(readRecentSearches(storage)).toEqual(['RTX 5070'])
    expect(
      readRecentSearches({
        getItem: () => {
          throw new Error('Storage blocked')
        },
      }),
    ).toEqual([])
    expect(
      persistRecentSearches(
        {
          setItem: () => {
            throw new Error('Storage blocked')
          },
        },
        ['x'],
      ),
    ).toBe(false)
  })
})
