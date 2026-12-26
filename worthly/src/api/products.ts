const API_URL = 'https://worthly-api.onrender.com'

export function trackAffiliateClick(event: {
  product_id?: number
  retailer: string
  placement: 'product_comparison' | 'ebay_search' | 'amazon_search'
}) {
  // Fire-and-forget: analytics must never delay or block the retailer navigation.
  void fetch(`${API_URL}/api/affiliate-clicks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(event),
    keepalive: true,
  }).catch(() => undefined)
}

export type ApiProduct = {
  id: number
  name: string
  brand: string | null
  category: string
  description: string | null
  model_number: string | null
  image_url: string | null
}

export async function getProducts(
  search?: string,
  limit = 50,
  offset = 0,
  category?: string,
  sortBy = 'name',
): Promise<ApiProduct[]> {
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
    sort_by: sortBy,
  })
  if (search?.trim()) params.set('search', search.trim())
  if (category) params.set('category', category)
  const endpoint = `${API_URL}/api/products?${params.toString()}`
  const response = await fetch(endpoint)

  if (!response.ok) {
    throw new Error('Unable to retrieve products')
  }

  return response.json()
}

export async function getProductById(productId: number): Promise<ApiProduct> {
  const response = await fetch(`${API_URL}/api/products/${productId}`)
  if (!response.ok) {
    throw new Error(
      response.status === 404
        ? 'Saved product is no longer available'
        : 'Unable to retrieve saved product',
    )
  }
  return response.json()
}

export async function getProductCategories(): Promise<string[]> {
  const response = await fetch(`${API_URL}/api/categories`)
  if (!response.ok) throw new Error('Unable to retrieve product categories')
  return response.json()
}

export type ProductCreate = {
  name: string
  brand: string | null
  category: string
  description: string | null
  model_number: string | null
}

export async function createProduct(
  product: ProductCreate,
  adminToken: string,
): Promise<ApiProduct> {
  const response = await fetch(`${API_URL}/api/products`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify(product),
  })

  if (!response.ok) {
    throw new Error('Unable to create product')
  }

  return response.json()
}
