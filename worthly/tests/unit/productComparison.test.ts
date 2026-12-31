import { describe, expect, it } from 'bun:test'
import type { ApiProduct } from '../../src/api/products'
import { MAX_COMPARE_PRODUCTS, toggleComparedProduct } from '../../src/lib/productComparison'

function product(id: number): ApiProduct {
  return {
    id,
    name: `Product ${id}`,
    brand: 'Example',
    category: 'Electronics',
    description: null,
    model_number: null,
    image_url: null,
  }
}

describe('catalogue product comparison', () => {
  it('adds unique products and removes selected products', () => {
    expect(toggleComparedProduct([product(1)], product(2)).map((item) => item.id)).toEqual([1, 2])
    expect(toggleComparedProduct([product(1)], product(1))).toEqual([])
  })

  it('enforces the four-product limit without mutating the selection', () => {
    const selected = [1, 2, 3, 4].map(product)
    const next = toggleComparedProduct(selected, product(5))
    expect(next.map((item) => item.id)).toEqual([1, 2, 3, 4])
    expect(next).not.toBe(selected)
    expect(MAX_COMPARE_PRODUCTS).toBe(4)
  })
})
