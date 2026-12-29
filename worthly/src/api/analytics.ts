import { requestJson } from './client'

export type ProductAnalytics = {
  price_count: number
  current_price: number | null
  average_price: number | null
  lowest_price: number | null
  highest_price: number | null
}

export async function getProductAnalytics(
  productId: number,
  signal?: AbortSignal,
): Promise<ProductAnalytics> {
  return requestJson<ProductAnalytics>(`/api/products/${productId}/analytics`, {
    fallbackMessage: 'Unable to retrieve product analytics',
    ...(signal ? { signal } : {}),
  })
}
