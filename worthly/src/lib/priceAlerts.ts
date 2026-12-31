/** Parse a user-entered CAD target using the same precision rules for create and edit. */
export function parsePriceAlertTarget(value: string): number | null {
  const normalized = value.trim()
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null
  const amount = Number(normalized)
  return Number.isFinite(amount) && amount > 0 ? amount : null
}

export type PriceAlert = {
  productId: number | null
  productName: string
  targetPrice: number
}

/** Parse saved targets defensively so malformed browser data cannot break the storefront. */
export function parsePriceAlerts(value: string | null): PriceAlert[] {
  if (!value) return []

  try {
    const parsed: unknown = JSON.parse(value)
    if (!Array.isArray(parsed)) return []

    const valid = parsed
      .filter((item): item is PriceAlert => {
        if (typeof item !== 'object' || item === null) return false
        const candidate = item as Record<string, unknown>
        const productId = candidate['productId']
        const hasValidProductId =
          productId === undefined ||
          productId === null ||
          (typeof productId === 'number' && Number.isInteger(productId) && productId > 0)
        return (
          hasValidProductId &&
          typeof candidate['productName'] === 'string' &&
          candidate['productName'].trim().length > 0 &&
          typeof candidate['targetPrice'] === 'number' &&
          Number.isFinite(candidate['targetPrice']) &&
          candidate['targetPrice'] > 0
        )
      })
      .map((item) => ({
        productId: typeof item.productId === 'number' ? item.productId : null,
        productName: item.productName.trim(),
        targetPrice: item.targetPrice,
      }))

    // Keep the most recently saved target if old storage contains duplicates.
    const latestByProduct = new Map<string, PriceAlert>()
    for (const alert of valid) {
      const key =
        alert.productId === null ? `legacy:${alert.productName}` : `product:${alert.productId}`
      latestByProduct.set(key, alert)
    }
    return Array.from(latestByProduct.values())
  } catch {
    return []
  }
}

export function readPriceAlerts(storage: Pick<Storage, 'getItem'>): PriceAlert[] {
  try {
    return parsePriceAlerts(storage.getItem('worthly-price-alerts'))
  } catch {
    return []
  }
}

export function persistPriceAlerts(
  storage: Pick<Storage, 'setItem'>,
  alerts: readonly PriceAlert[],
): boolean {
  try {
    storage.setItem('worthly-price-alerts', JSON.stringify(alerts))
    return true
  } catch {
    return false
  }
}

export function lowestInStockCadPrice(
  prices: readonly { price: number; currency: string; in_stock: boolean }[],
): number | null {
  const eligible = prices
    .filter(
      (price) =>
        price.currency === 'CAD' &&
        price.in_stock &&
        Number.isFinite(price.price) &&
        price.price >= 0,
    )
    .map((price) => price.price)
  return eligible.length > 0 ? Math.min(...eligible) : null
}
