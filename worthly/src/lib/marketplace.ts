export type VerificationFreshness = {
  label: string
  tone: 'muted' | 'fresh' | 'recent' | 'stale'
}

export function verificationFreshness(
  value: string | null | undefined,
  now = Date.now(),
): VerificationFreshness {
  if (!value) return { label: 'Verification date unavailable', tone: 'muted' }
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp) || timestamp > now + 5 * 60 * 1000) {
    return { label: 'Verification date unavailable', tone: 'muted' }
  }

  const ageHours = (now - timestamp) / (60 * 60 * 1000)
  if (ageHours <= 24) return { label: 'Recently verified', tone: 'fresh' }
  if (ageHours <= 24 * 7) return { label: 'Verified within 7 days', tone: 'recent' }
  return { label: 'Verification may be out of date', tone: 'stale' }
}

/** Returns true when a catalogue price lacks a recent retailer verification. */
export function marketplacePriceNeedsRecheck(
  sourceUpdatedAt: string | null | undefined,
  now = Date.now(),
): boolean {
  const tone = verificationFreshness(sourceUpdatedAt, now).tone
  return tone === 'stale' || tone === 'muted'
}

export function parseMarketplaceAmount(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null
  if (typeof value === 'string' && value.trim() === '') return null
  const amount = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(amount) && amount >= 0 ? amount : null
}

export function formatMarketplaceMoney(value: number | null, currency: string): string {
  if (value === null || !Number.isFinite(value)) return 'Price unavailable'
  try {
    return new Intl.NumberFormat('en-CA', { style: 'currency', currency }).format(value)
  } catch {
    return `${value.toFixed(2)} ${currency}`
  }
}

export function safeRetailerUrl(value: string | null): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null
  } catch {
    return null
  }
}

export function formatMarketplaceDate(value: string | null | undefined): string | null {
  if (!value) return null
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp)) return null
  return new Intl.DateTimeFormat('en-CA').format(new Date(timestamp))
}

/**
 * Returns the newest trustworthy timestamp across the dates available for an offer.
 * Future timestamps beyond a small clock-skew allowance are ignored.
 */
export function latestMarketplaceTimestamp(
  ...values: Array<string | null | undefined>
): number | null {
  const now = Date.now()
  const timestamps = values
    .map((value) => (value ? Date.parse(value) : Number.NaN))
    .filter((timestamp) => Number.isFinite(timestamp) && timestamp <= now + 5 * 60 * 1000)

  return timestamps.length ? Math.max(...timestamps) : null
}

/** Returns item price plus known shipping, or null when either amount is unknown. */
export function marketplaceKnownTotal(
  price: number | null,
  shipping: number | null,
): number | null {
  if (
    price === null ||
    shipping === null ||
    !Number.isFinite(price) ||
    !Number.isFinite(shipping) ||
    price < 0 ||
    shipping < 0
  ) {
    return null
  }

  const total = price + shipping
  return Number.isFinite(total) ? total : null
}
