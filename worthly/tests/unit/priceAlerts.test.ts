import { describe, expect, it, mock } from 'bun:test'
import {
  lowestInStockCadPrice,
  parsePriceAlertTarget,
  parsePriceAlerts,
  persistPriceAlerts,
  readPriceAlerts,
  type PriceAlert,
} from '../../src/lib/priceAlerts'

const savedAlerts: PriceAlert[] = [
  { productId: 12, productName: 'Wireless headphones', targetPrice: 99.99 },
  { productId: null, productName: 'Legacy keyboard', targetPrice: 45 },
]

describe('price alert storage helpers', () => {
  it('validates target prices consistently for creation and editing', () => {
    expect(parsePriceAlertTarget('99')).toBe(99)
    expect(parsePriceAlertTarget(' 99.9 ')).toBe(99.9)
    expect(parsePriceAlertTarget('0.01')).toBe(0.01)
    expect(parsePriceAlertTarget('0')).toBeNull()
    expect(parsePriceAlertTarget('-1')).toBeNull()
    expect(parsePriceAlertTarget('1.234')).toBeNull()
    expect(parsePriceAlertTarget('1e3')).toBeNull()
    expect(parsePriceAlertTarget('Infinity')).toBeNull()
    expect(parsePriceAlertTarget('')).toBeNull()
    expect(parsePriceAlertTarget('   ')).toBeNull()
  })
  it('returns an empty list for absent, malformed, or non-array saved data', () => {
    expect(parsePriceAlerts(null)).toEqual([])
    expect(parsePriceAlerts('')).toEqual([])
    expect(parsePriceAlerts('{invalid json')).toEqual([])
    expect(parsePriceAlerts(JSON.stringify({ alerts: savedAlerts }))).toEqual([])
  })

  it('accepts valid saved alerts and normalizes legacy product IDs', () => {
    expect(parsePriceAlerts(JSON.stringify(savedAlerts))).toEqual(savedAlerts)
    expect(
      parsePriceAlerts(
        JSON.stringify([
          { productName: '  Legacy mouse  ', targetPrice: 25 },
          { productId: null, productName: 'Legacy keyboard', targetPrice: 40 },
        ]),
      ),
    ).toEqual([
      { productId: null, productName: 'Legacy mouse', targetPrice: 25 },
      { productId: null, productName: 'Legacy keyboard', targetPrice: 40 },
    ])
  })

  it('rejects invalid IDs, blank names, and non-positive or non-finite targets', () => {
    const invalid = [
      { productId: 0, productName: 'Mouse', targetPrice: 20 },
      { productId: -1, productName: 'Mouse', targetPrice: 20 },
      { productId: 1.5, productName: 'Mouse', targetPrice: 20 },
      { productId: '1', productName: 'Mouse', targetPrice: 20 },
      { productId: 1, productName: '   ', targetPrice: 20 },
      { productId: 1, productName: 'Mouse', targetPrice: 0 },
      { productId: 1, productName: 'Mouse', targetPrice: -1 },
      { productId: 1, productName: 'Mouse', targetPrice: Number.NaN },
      null,
      'not an alert',
    ]

    expect(parsePriceAlerts(JSON.stringify(invalid))).toEqual([])
  })

  it('keeps the latest saved target for duplicate products', () => {
    expect(
      parsePriceAlerts(
        JSON.stringify([
          { productId: 12, productName: 'Headphones', targetPrice: 120 },
          { productId: 42, productName: 'Keyboard', targetPrice: 60 },
          { productId: 12, productName: 'Headphones', targetPrice: 95 },
          { productName: 'Legacy item', targetPrice: 30 },
          { productName: 'Legacy item', targetPrice: 25 },
        ]),
      ),
    ).toEqual([
      { productId: 12, productName: 'Headphones', targetPrice: 95 },
      { productId: 42, productName: 'Keyboard', targetPrice: 60 },
      { productId: null, productName: 'Legacy item', targetPrice: 25 },
    ])
  })

  it('reads the expected storage key and safely handles unavailable storage', () => {
    const getItem = mock(() => JSON.stringify(savedAlerts))
    expect(readPriceAlerts({ getItem })).toEqual(savedAlerts)
    expect(getItem).toHaveBeenCalledWith('worthly-price-alerts')

    expect(
      readPriceAlerts({
        getItem: () => {
          throw new Error('Storage access denied')
        },
      }),
    ).toEqual([])
  })

  it('persists alerts as JSON and reports storage write failures', () => {
    const setItem = mock(() => undefined)
    expect(persistPriceAlerts({ setItem }, savedAlerts)).toBe(true)
    expect(setItem).toHaveBeenCalledWith('worthly-price-alerts', JSON.stringify(savedAlerts))

    expect(
      persistPriceAlerts(
        {
          setItem: () => {
            throw new Error('Quota exceeded')
          },
        },
        savedAlerts,
      ),
    ).toBe(false)
  })
})

describe('price target progress', () => {
  it('uses only finite, non-negative, in-stock CAD offers', () => {
    expect(
      lowestInStockCadPrice([
        { price: 120, currency: 'CAD', in_stock: true },
        { price: 95, currency: 'CAD', in_stock: true },
        { price: 80, currency: 'USD', in_stock: true },
        { price: 70, currency: 'CAD', in_stock: false },
        { price: Number.NaN, currency: 'CAD', in_stock: true },
        { price: -1, currency: 'CAD', in_stock: true },
      ]),
    ).toBe(95)
  })

  it('returns null when no comparable in-stock CAD price exists', () => {
    expect(lowestInStockCadPrice([])).toBeNull()
    expect(
      lowestInStockCadPrice([
        { price: 10, currency: 'USD', in_stock: true },
        { price: 12, currency: 'CAD', in_stock: false },
      ]),
    ).toBeNull()
  })
})
