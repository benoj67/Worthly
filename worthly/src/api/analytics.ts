
const API_URL = 'https://worthly-api.onrender.com'

export type ProductAnalytics = {
  price_count: number
  current_price: number | null
  average_price: number | null
  lowest_price: number | null
  highest_price: number | null
}

export async function getProductAnalytics(
  productId: number
): Promise<ProductAnalytics> {
  const response = await fetch(
    `${API_URL}/api/products/${productId}/analytics`
  )

  if (!response.ok) {
    throw new Error('Unable to retrieve product analytics')
  }

  return response.json()
}
