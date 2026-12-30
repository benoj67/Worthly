import type { ApiProduct } from '../api/products'

export const MAX_COMPARE_PRODUCTS = 4

export function toggleComparedProduct(
  products: readonly ApiProduct[],
  product: ApiProduct,
): ApiProduct[] {
  if (products.some((item) => item.id === product.id)) {
    return products.filter((item) => item.id !== product.id)
  }
  if (products.length >= MAX_COMPARE_PRODUCTS) return [...products]
  return [...products, product]
}
