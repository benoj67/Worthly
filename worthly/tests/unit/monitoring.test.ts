import { describe, expect, it } from 'bun:test'
import { sanitizeMonitoringEvent } from '../../src/lib/monitoringPrivacy'

describe('monitoring privacy safeguards', () => {
  it('removes query strings, fragments, headers, cookies, and request bodies', () => {
    const event = {
      request: {
        url: 'https://worthly.example/api/products?q=personal-search#details',
        headers: { Authorization: 'Bearer secret' },
        cookies: 'session=secret',
        data: { email: 'private@example.com' },
      },
    }

    expect(sanitizeMonitoringEvent(event)).toEqual({
      request: { url: 'https://worthly.example/api/products' },
    })
  })

  it('leaves events without request metadata unchanged', () => {
    const event = { message: 'Unexpected rendering error' }
    expect(sanitizeMonitoringEvent(event)).toBe(event)
  })

  it('removes malformed request URLs rather than reporting them', () => {
    const event = { request: { url: 'not a valid absolute URL' } }
    expect(sanitizeMonitoringEvent(event).request?.url).toBeUndefined()
  })
})
