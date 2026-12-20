
const API_URL = 'https://worthly-api.onrender.com'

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
  productId: number
): Promise<DealScore | null> {
  const response = await fetch(
    `${API_URL}/api/products/${productId}/deal-score`
  )

  if (!response.ok) {
    throw new Error('Unable to retrieve deal score')
  }

  return response.json()
}
