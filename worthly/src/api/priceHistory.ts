
const API_URL = 'http://127.0.0.1:8001'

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
  productId: number
): Promise<PriceHistoryRecord[]> {
  const response = await fetch(
    `${API_URL}/api/products/${productId}/prices`
  )

  if (!response.ok) {
    throw new Error('Unable to retrieve price history')
  }

  return response.json()
}
