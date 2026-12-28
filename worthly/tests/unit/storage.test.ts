import { describe, expect, it } from 'bun:test'
import { persistWatchlist } from '../../src/lib/storage'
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
