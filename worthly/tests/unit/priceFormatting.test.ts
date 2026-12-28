import { describe, expect, it } from 'bun:test'
import {
  formatProductPrice,
  getPriceRecordAgeInDays,
  getPriceRecordTimestamp,
} from '../../src/lib/priceFormatting'

describe('price comparison formatting', () => {
  const now = Date.parse('2026-12-27T12:00:00.000Z')

  it('formats valid currencies and falls back safely for malformed amounts or currency codes', () => {
    expect(formatProductPrice(12.5, 'CAD')).toContain('12.50')
    expect(formatProductPrice(12.5, '??')).toBe('12.50 ??')
    expect(formatProductPrice(12.5, null)).toBe('12.50 Unknown currency')
    expect(formatProductPrice(Number.NaN, 'CAD')).toBe('Price unavailable')
    expect(formatProductPrice(-1, 'CAD')).toBe('Price unavailable')
  })

  it('rejects invalid and implausibly future price record timestamps', () => {
    expect(getPriceRecordTimestamp('not-a-date', now)).toBeNull()
    expect(getPriceRecordTimestamp('2026-12-28T12:00:00.000Z', now)).toBeNull()
    expect(getPriceRecordTimestamp('2026-12-27T12:02:00.000Z', now)).toBe(
      now + 2 * 60_000,
    )
  })

  it('calculates age only from trustworthy timestamps', () => {
    expect(getPriceRecordAgeInDays('2026-12-20T12:00:00.000Z', now)).toBe(7)
    expect(getPriceRecordAgeInDays('2026-12-27T11:00:00.000Z', now)).toBe(0)
    expect(getPriceRecordAgeInDays('2026-12-28T12:00:00.000Z', now)).toBeNull()
    expect(getPriceRecordAgeInDays('not-a-date', now)).toBeNull()
  })
})
