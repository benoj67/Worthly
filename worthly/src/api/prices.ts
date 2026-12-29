import { requestJson } from './client'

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
  productId: number,
  signal?: AbortSignal,
): Promise<ProductPrice[]> {
  return requestJson<ProductPrice[]>(`/api/products/${productId}/compare`, {
    fallbackMessage: 'Unable to retrieve price comparisons',
    ...(signal ? { signal } : {}),
  })
}

export type ProductPriceCreate = {
  product_id: number
  retailer_id: number
  price: number
  currency: string
  product_url: string | null
  in_stock: boolean
}

export async function createProductPrice(price: ProductPriceCreate, adminToken: string) {
  return requestJson('/api/prices', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify(price),
    fallbackMessage: 'Unable to save product price',
  })
}
