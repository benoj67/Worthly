import { describe, expect, it } from 'bun:test'
import {
  formatMarketplaceDate,
  formatMarketplaceMoney,
  latestMarketplaceTimestamp,
  marketplaceKnownTotal,
  marketplaceHasKnownShipping,
  marketplaceRelevanceScore,
  parseMarketplaceAmount,
  safeRetailerUrl,
  marketplacePriceNeedsRecheck,
  verificationFreshness,
} from '../../src/lib/marketplace'

describe('marketplace display helpers', () => {
  it('ranks exact, prefix, phrase, and token matches consistently', () => {
    expect(marketplaceRelevanceScore('iPhone 16 Pro', 'iPhone 16 Pro')).toBe(1_000)
    expect(marketplaceRelevanceScore('iPhone 16 Pro case', 'iPhone 16')).toBe(800)
    expect(marketplaceRelevanceScore('Protective case for iPhone 16', 'iPhone 16')).toBe(600)
    expect(marketplaceRelevanceScore('Case for iPhone 16', 'iPhone 16 Pro')).toBe(87)
    expect(marketplaceRelevanceScore('Wireless charging pad', 'iPhone 16')).toBe(0)
  })

  it('normalizes punctuation, casing, and diacritics for relevance matching', () => {
    expect(marketplaceRelevanceScore('Café-style coffee maker', 'café style')).toBe(800)
    expect(marketplaceRelevanceScore('IPHONE—16', 'iphone 16')).toBe(1_000)
    expect(marketplaceRelevanceScore('   ', 'phone')).toBe(0)
    expect(marketplaceRelevanceScore('phone case', '   ')).toBe(0)
  })

  it('labels verification freshness using a supplied clock', () => {
    const now = Date.parse('2026-12-26T12:00:00.000Z')

    expect(verificationFreshness('2026-12-26T11:00:00.000Z', now).tone).toBe('fresh')
    expect(verificationFreshness('2026-12-23T12:00:00.000Z', now).tone).toBe('recent')
    expect(verificationFreshness('2026-12-10T12:00:00.000Z', now).tone).toBe('stale')
  })

  it('treats missing, malformed, and future verification dates as unavailable', () => {
    const now = Date.parse('2026-12-26T12:00:00.000Z')

    expect(verificationFreshness(null, now).tone).toBe('muted')
    expect(verificationFreshness('not-a-date', now).tone).toBe('muted')
    expect(verificationFreshness('2027-01-01T00:00:00.000Z', now).tone).toBe('muted')
  })

  it('requires catalogue prices to be rechecked when verification is stale or unavailable', () => {
    const now = Date.parse('2026-12-26T12:00:00.000Z')

    expect(marketplacePriceNeedsRecheck('2026-12-26T11:00:00.000Z', now)).toBe(false)
    expect(marketplacePriceNeedsRecheck('2026-12-23T12:00:00.000Z', now)).toBe(false)
    expect(marketplacePriceNeedsRecheck('2026-12-10T12:00:00.000Z', now)).toBe(true)
    expect(marketplacePriceNeedsRecheck(null, now)).toBe(true)
    expect(marketplacePriceNeedsRecheck('not-a-date', now)).toBe(true)
  })

  it('uses the newest valid date across listing, verification, and recording timestamps', () => {
    const now = Date.now()
    const olderVerification = new Date(now - 3 * 24 * 60 * 60 * 1000).toISOString()
    const newerRecording = new Date(now - 60 * 60 * 1000).toISOString()
    const newestListing = new Date(now - 10 * 60 * 1000).toISOString()

    expect(latestMarketplaceTimestamp(olderVerification, newerRecording, newestListing)).toBe(
      Date.parse(newestListing),
    )
    expect(latestMarketplaceTimestamp('invalid-date', null, undefined)).toBeNull()
    expect(latestMarketplaceTimestamp(new Date(now + 60 * 60 * 1000).toISOString())).toBeNull()
  })

  it('calculates comparable totals only when item price and shipping are both known', () => {
    expect(marketplaceKnownTotal(100, 12.5)).toBe(112.5)
    expect(marketplaceKnownTotal(0, 0)).toBe(0)
    expect(marketplaceKnownTotal(100, null)).toBeNull()
    expect(marketplaceKnownTotal(null, 12.5)).toBeNull()
    expect(marketplaceKnownTotal(-1, 5)).toBeNull()
    expect(marketplaceKnownTotal(100, Number.POSITIVE_INFINITY)).toBeNull()
    expect(marketplaceKnownTotal(Number.MAX_VALUE, Number.MAX_VALUE)).toBeNull()
  })

  it('distinguishes known shipping amounts from unknown or invalid amounts', () => {
    expect(marketplaceHasKnownShipping(0)).toBe(true)
    expect(marketplaceHasKnownShipping(8.99)).toBe(true)
    expect(marketplaceHasKnownShipping(null)).toBe(false)
    expect(marketplaceHasKnownShipping(-1)).toBe(false)
    expect(marketplaceHasKnownShipping(Number.NaN)).toBe(false)
    expect(marketplaceHasKnownShipping(Number.POSITIVE_INFINITY)).toBe(false)
  })

  it('normalizes non-negative marketplace prices and rejects invalid amounts', () => {
    expect(parseMarketplaceAmount(12.5)).toBe(12.5)
    expect(parseMarketplaceAmount('12.5')).toBe(12.5)
    expect(parseMarketplaceAmount(null)).toBeNull()
    expect(parseMarketplaceAmount('')).toBeNull()
    expect(parseMarketplaceAmount(true)).toBeNull()
    expect(parseMarketplaceAmount('not-a-price')).toBeNull()
    expect(parseMarketplaceAmount(-1)).toBeNull()
    expect(parseMarketplaceAmount(Number.POSITIVE_INFINITY)).toBeNull()
  })

  it('formats finite prices and safely handles invalid values or currencies', () => {
    expect(formatMarketplaceMoney(12.5, 'CAD')).toContain('12.50')
    expect(formatMarketplaceMoney(null, 'CAD')).toBe('Price unavailable')
    expect(formatMarketplaceMoney(Number.NaN, 'CAD')).toBe('Price unavailable')
    expect(formatMarketplaceMoney(12.5, 'NOT_A_CURRENCY')).toBe('12.50 NOT_A_CURRENCY')
  })

  it('only allows absolute HTTP and HTTPS retailer links', () => {
    expect(safeRetailerUrl('https://example.com/item')).toBe('https://example.com/item')
    expect(safeRetailerUrl('http://example.com/item')).toBe('http://example.com/item')
    expect(safeRetailerUrl('javascript:alert(1)')).toBeNull()
    expect(safeRetailerUrl('/relative/item')).toBeNull()
    expect(safeRetailerUrl(null)).toBeNull()
  })

  it('formats valid dates and omits malformed timestamps', () => {
    expect(formatMarketplaceDate('2026-12-26T12:00:00.000Z')).toBeTruthy()
    expect(formatMarketplaceDate('not-a-date')).toBeNull()
    expect(formatMarketplaceDate(undefined)).toBeNull()
  })
})
