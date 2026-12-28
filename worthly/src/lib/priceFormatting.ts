const DAY_IN_MS = 86_400_000
const FUTURE_CLOCK_SKEW_MS = 5 * 60_000

/** Reject invalid or implausibly future timestamps before using them for freshness. */
export function getPriceRecordTimestamp(
  recordedAt: string | null | undefined,
  now = Date.now(),
): number | null {
  if (!recordedAt) return null
  const timestamp = Date.parse(recordedAt)
  if (!Number.isFinite(timestamp) || timestamp > now + FUTURE_CLOCK_SKEW_MS) return null
  return timestamp
}

export function getPriceRecordAgeInDays(
  recordedAt: string | null | undefined,
  now = Date.now(),
): number | null {
  const timestamp = getPriceRecordTimestamp(recordedAt, now)
  if (timestamp === null) return null
  return Math.max(0, Math.floor((now - timestamp) / DAY_IN_MS))
}

/** Format retailer amounts defensively so a malformed currency cannot crash comparison cards. */
export function formatProductPrice(
  amount: number,
  currency: string | null | undefined,
): string {
  if (!Number.isFinite(amount) || amount < 0) return 'Price unavailable'

  const normalizedCurrency = currency?.trim().toUpperCase() ?? ''
  if (!/^[A-Z]{3}$/.test(normalizedCurrency)) {
    return amount.toFixed(2) + ' ' + (normalizedCurrency || 'Unknown currency')
  }

  try {
    return new Intl.NumberFormat('en-CA', {
      style: 'currency',
      currency: normalizedCurrency,
    }).format(amount)
  } catch {
    return amount.toFixed(2) + ' ' + normalizedCurrency
  }
}
