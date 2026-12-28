import { afterEach, describe, expect, it, mock } from 'bun:test'
import { apiUrl, requestJson } from '../../src/api/client'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
})

describe('shared API client', () => {
  it('normalizes API paths without introducing duplicate slashes', () => {
    expect(apiUrl('/api/products')).toBe(
      'https://worthly-api.onrender.com/api/products',
    )
    expect(apiUrl('api/products')).toBe(
      'https://worthly-api.onrender.com/api/products',
    )
  })

  it('returns parsed JSON for successful responses', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ status: 'healthy' }),
      } as Response),
    ) as unknown as typeof fetch

    await expect(
      requestJson('/api/health', {
        fallbackMessage: 'Health check failed',
      }),
    ).resolves.toEqual({ status: 'healthy' })
  })

  it('returns undefined for successful empty responses', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve({ ok: true, status: 204 } as Response),
    ) as unknown as typeof fetch

    await expect(
      requestJson<void>('/api/example', {
        fallbackMessage: 'Request failed',
      }),
    ).resolves.toBeUndefined()
  })

  it('prefers a safe server detail when one is supplied', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve({
        ok: false,
        status: 409,
        json: async () => ({ detail: 'This identifier is already assigned.' }),
      } as Response),
    ) as unknown as typeof fetch

    await expect(
      requestJson('/api/products/1/identifiers', {
        fallbackMessage: 'Unable to save identifier',
      }),
    ).rejects.toThrow('This identifier is already assigned.')
  })

  it('uses the fallback for non-JSON server errors', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve({
        ok: false,
        status: 502,
        json: async () => {
          throw new SyntaxError('Invalid JSON')
        },
      } as Response),
    ) as unknown as typeof fetch

    await expect(
      requestJson('/api/products', {
        fallbackMessage: 'Unable to retrieve products',
      }),
    ).rejects.toThrow('Unable to retrieve products')
  })

  it('supports endpoint-specific status messages', async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve({
        ok: false,
        status: 404,
        json: async () => ({ detail: 'Product not found' }),
      } as Response),
    ) as unknown as typeof fetch

    await expect(
      requestJson('/api/products/404', {
        fallbackMessage: 'Unable to retrieve product',
        errorMessage: (status, detail) =>
          status === 404
            ? 'Saved product is no longer available'
            : detail || 'Request failed',
      }),
    ).rejects.toThrow('Saved product is no longer available')
  })

  it('passes request options such as AbortSignal through to fetch', async () => {
    const controller = new AbortController()
    const fetchMock = mock(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ status: 'healthy' }),
      } as Response),
    )
    globalThis.fetch = fetchMock as unknown as typeof fetch

    await requestJson('/api/health', {
      fallbackMessage: 'Health check failed',
      signal: controller.signal,
      headers: { 'X-Request-Source': 'unit-test' },
    })

    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      signal: controller.signal,
      headers: { 'X-Request-Source': 'unit-test' },
    })
  })

  it('does not swallow network or cancellation errors', async () => {
    const networkFailure = new TypeError('Network unavailable')
    globalThis.fetch = mock(() =>
      Promise.reject(networkFailure),
    ) as unknown as typeof fetch

    await expect(
      requestJson('/api/products', {
        fallbackMessage: 'Unable to retrieve products',
      }),
    ).rejects.toBe(networkFailure)
  })
})
