import { describe, expect, it } from 'bun:test'
import { productQueries, productQueryKeys } from '../../src/api/queries'

describe('TanStack Query product cache keys', () => {
  it('normalizes equivalent search parameters to the same cache key', () => {
    expect(
      productQueryKeys.list({ search: '  headphones ', limit: 50, offset: 0 }),
    ).toEqual(
      productQueryKeys.list({ search: 'headphones', limit: 50, offset: 0 }),
    )
  })

  it('keeps category, sort order, and pagination isolated', () => {
    const base = productQueryKeys.list({ search: 'laptop' })
    expect(productQueryKeys.list({ search: 'laptop', category: 'Computers' })).not.toEqual(base)
    expect(productQueryKeys.list({ search: 'laptop', sortBy: 'newest' })).not.toEqual(base)
    expect(productQueryKeys.list({ search: 'laptop', offset: 50 })).not.toEqual(base)
  })

  it('uses stable keys for product details and categories', () => {
    expect(productQueryKeys.detail(12)).toEqual(['products', 'detail', 12])
    expect(productQueryKeys.categories).toEqual(['product-categories'])
  })

  it('provides a query function for every product query', () => {
    expect(typeof productQueries.list({ search: 'camera' }).queryFn).toBe('function')
    expect(typeof productQueries.byId(12).queryFn).toBe('function')
    expect(typeof productQueries.categories().queryFn).toBe('function')
  })
})
