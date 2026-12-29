import { requestJson } from './client'

export type PriceHistoryRecord = {
  id: number
  product_id: number
  retailer_id: number
  price: number
  currency: string
  product_url: string | null
  in_stock: boolean
  recorded_at: string
}

export async function getPriceHistory(
  productId: number,
  signal?: AbortSignal,
): Promise<PriceHistoryRecord[]> {
  return requestJson<PriceHistoryRecord[]>(`/api/products/${productId}/prices`, {
    fallbackMessage: 'Unable to retrieve price history',
    ...(signal ? { signal } : {}),
  })
}
