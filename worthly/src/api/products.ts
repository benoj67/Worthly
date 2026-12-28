import { apiUrl, requestJson } from './client'

export function trackAffiliateClick(event: {
  product_id?: number
  retailer: string
  placement: 'product_comparison' | 'ebay_search' | 'amazon_search'
}) {
  // Fire-and-forget: analytics must never delay or block retailer navigation.
  void fetch(apiUrl('/api/affiliate-clicks'), {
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

  return requestJson<ApiProduct[]>(`/api/products?${params.toString()}`, {
    fallbackMessage: 'Unable to retrieve products',
  })
}

export async function getProductById(productId: number): Promise<ApiProduct> {
  return requestJson<ApiProduct>(`/api/products/${productId}`, {
    fallbackMessage: 'Unable to retrieve saved product',
    errorMessage: (status, detail) =>
      status === 404
        ? 'Saved product is no longer available'
        : detail || 'Unable to retrieve saved product',
  })
}

export async function getProductCategories(): Promise<string[]> {
  return requestJson<string[]>('/api/categories', {
    fallbackMessage: 'Unable to retrieve product categories',
  })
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
  return requestJson<ApiProduct>('/api/products', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify(product),
    fallbackMessage: 'Unable to create product',
  })
}
