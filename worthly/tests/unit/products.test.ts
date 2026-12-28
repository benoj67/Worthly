import { afterEach, describe, expect, it, mock } from 'bun:test'
import {
  createProduct,
  getProductById,
  getProductCategories,
  getProducts,
  trackAffiliateClick,
} from '../../src/api/products'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

describe('product API client', () => {
  it('builds a normalized, encoded product search request', async () => {
    const fetchMock = mock((...args: Parameters<typeof fetch>) => {
      void args
      return Promise.resolve({
        ok: true,
        json: async () => [{ id: 7, name: 'Wireless headphones' }],
      } as Response)
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch

    await expect(
      getProducts('  wireless headphones  ', 20, 10, 'Audio', 'newest'),
    ).resolves.toEqual([{ id: 7, name: 'Wireless headphones' }])

    const requestedUrl = new URL(fetchMock.mock.calls[0][0] as string)
    expect(requestedUrl.pathname).toBe('/api/products')
    expect(requestedUrl.searchParams.get('search')).toBe('wireless headphones')
    expect(requestedUrl.searchParams.get('limit')).toBe('20')
    expect(requestedUrl.searchParams.get('offset')).toBe('10')
    expect(requestedUrl.searchParams.get('category')).toBe('Audio')
    expect(requestedUrl.searchParams.get('sort_by')).toBe('newest')
  })

  it('omits blank searches and optional categories', async () => {
    const fetchMock = mock((...args: Parameters<typeof fetch>) => {
      void args
      return Promise.resolve({ ok: true, json: async () => [] } as Response)
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch

    await getProducts('   ')

    const requestedUrl = new URL(fetchMock.mock.calls[0][0] as string)
    expect(requestedUrl.searchParams.has('search')).toBe(false)
    expect(requestedUrl.searchParams.has('category')).toBe(false)
    expect(requestedUrl.searchParams.get('sort_by')).toBe('name')
    expect(requestedUrl.searchParams.get('limit')).toBe('50')
    expect(requestedUrl.searchParams.get('offset')).toBe('0')
  })

  it('returns a clear error when the product endpoint fails', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve({ ok: false, status: 503 }),
    ) as unknown as typeof fetch
    await expect(getProducts('laptop')).rejects.toThrow('Unable to retrieve products')
  })

  it('returns product categories from the API', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve({
        ok: true,
        json: async () => ['Audio', 'Computers'],
      }),
    ) as unknown as typeof fetch
    await expect(getProductCategories()).resolves.toEqual(['Audio', 'Computers'])
  })

  it('requests a saved product by its numeric ID', async () => {
    const product = {
      id: 42,
      name: 'Wireless headphones',
      brand: 'Worthly Audio',
      category: 'Electronics',
      description: null,
      model_number: null,
      image_url: null,
    }
    const fetchMock = mock(() =>
      Promise.resolve({ ok: true, status: 200, json: async () => product }),
    )
    globalThis.fetch = fetchMock as unknown as typeof fetch

    await expect(getProductById(42)).resolves.toEqual(product)
    expect(fetchMock).toHaveBeenCalledWith(
      'https://worthly-api.onrender.com/api/products/42',
      expect.anything(),
    )
  })

  it('uses a specific message when a saved product no longer exists', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve({ ok: false, status: 404 }),
    ) as unknown as typeof fetch
    await expect(getProductById(404)).rejects.toThrow('Saved product is no longer available')
  })

  it('preserves a useful server error when creating a product fails', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve({
        ok: false,
        status: 422,
        json: async () => ({ detail: 'Product name is required.' }),
      }),
    ) as unknown as typeof fetch

    await expect(
      createProduct(
        {
          name: '',
          brand: null,
          category: 'Electronics',
          description: null,
          model_number: null,
        },
        'admin-secret',
      ),
    ).rejects.toThrow('Product name is required.')
  })

  it('sends product creation with JSON and bearer authorization', async () => {
    const product = {
      name: 'Wireless headphones',
      brand: 'Worthly Audio',
      category: 'Electronics',
      description: null,
      model_number: 'WA-100',
    }
    const response = { id: 91, ...product, image_url: null }
    const fetchMock = mock(() =>
      Promise.resolve({ ok: true, status: 201, json: async () => response }),
    )
    globalThis.fetch = fetchMock as unknown as typeof fetch

    await expect(createProduct(product, 'admin-token')).resolves.toEqual(response)
    expect(fetchMock).toHaveBeenCalledWith(
      'https://worthly-api.onrender.com/api/products',
      expect.objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer admin-token',
        },
        body: JSON.stringify(product),
      }),
    )
  })

  it('records affiliate clicks without allowing analytics failure to interrupt navigation', async () => {
    const fetchMock = mock(() => Promise.reject(new Error('offline')))
    globalThis.fetch = fetchMock as unknown as typeof fetch

    expect(() =>
      trackAffiliateClick({
        product_id: 12,
        retailer: 'Example Retailer',
        placement: 'product_comparison',
      }),
    ).not.toThrow()

    expect(fetchMock).toHaveBeenCalledWith(
      'https://worthly-api.onrender.com/api/affiliate-clicks',
      expect.objectContaining({
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
  })
})
