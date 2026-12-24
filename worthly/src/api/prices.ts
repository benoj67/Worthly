
const API_URL = 'https://worthly-api.onrender.com'

export type ProductPrice = {
  id: number
  product_id: number
  retailer_id: number
  retailer_name: string
  offer_id: number | null
  price: number
  retail_price: number | null
  currency: string
  product_url: string | null
  shipping_information: string | null
  availability: string | null
  in_stock: boolean
  recorded_at: string
}

export async function getProductPrices(
  productId: number
): Promise<ProductPrice[]> {
  const response = await fetch(
    `${API_URL}/api/products/${productId}/compare`
  )

  if (!response.ok) {
    throw new Error('Unable to retrieve price comparisons')
  }

  return response.json()
}


export type ProductPriceCreate = {
  product_id: number
  retailer_id: number
  price: number
  currency: string
  product_url: string | null
  in_stock: boolean
}

export async function createProductPrice(
  price: ProductPriceCreate,
  adminToken: string
) {
  const response = await fetch(`${API_URL}/api/prices`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify(price),
  })

  if (!response.ok) {
    const errorData = await response.json().catch(() => null)

    throw new Error(
      errorData?.detail || 'Unable to save product price'
    )
  }

  return response.json()
}
