/**
 * Strip query strings and request payload metadata before any event leaves the browser.
 * Search terms and form contents should not be included in error reports.
 */
export function sanitizeMonitoringEvent<T extends object>(event: T): T {
  const request = (event as { request?: unknown }).request
  if (typeof request !== 'object' || request === null) return event

  const metadata = request as Record<string, unknown>
  if (typeof metadata.url === 'string') {
    try {
      const url = new URL(metadata.url)
      url.search = ''
      url.hash = ''
      metadata.url = url.toString()
    } catch {
      metadata.url = undefined
    }
  }

  delete metadata.headers
  delete metadata.cookies
  delete metadata.data
  return event
}
