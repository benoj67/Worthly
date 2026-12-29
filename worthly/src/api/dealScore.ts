import { requestJson } from './client'

export type DealScore = {
  product_id: number
  deal_score: number
  current_price: number
  average_price: number
  lowest_price: number
  discount_from_average_percent: number
  distance_from_lowest_percent: number
}

export async function getProductDealScore(
  productId: number,
  signal?: AbortSignal,
): Promise<DealScore | null> {
  return requestJson<DealScore | null>(`/api/products/${productId}/deal-score`, {
    fallbackMessage: 'Unable to retrieve deal score',
    ...(signal ? { signal } : {}),
  })
}
