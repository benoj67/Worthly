/**
 * Strip query strings and request payload metadata before any event leaves the browser.
 * Search terms and form contents should not be included in error reports.
 */
export function sanitizeMonitoringEvent<T extends object>(event: T): T {
  const request = (event as { request?: unknown }).request
  if (typeof request !== 'object' || request === null) return event

  const metadata = request as Record<string, unknown>
  if (typeof metadata['url'] === 'string') {
    try {
      const url = new URL(metadata['url'])
      url.search = ''
      url.hash = ''
      metadata['url'] = url.toString()
    } catch {
      metadata['url'] = undefined
    }
  }

  delete metadata['headers']
  delete metadata['cookies']
  delete metadata['data']
  return event
}

/**
 * Browser breadcrumbs can contain the same search URLs and request metadata as events.
 * Remove those fields before breadcrumbs are attached to a report.
 */
export function sanitizeMonitoringBreadcrumb<T extends object>(breadcrumb: T): T {
  const data = (breadcrumb as { data?: unknown }).data
  if (typeof data !== 'object' || data === null) return breadcrumb

  const metadata = data as Record<string, unknown>
  for (const key of ['url', 'from', 'to']) {
    if (typeof metadata[key] !== 'string') continue
    try {
      const url = new URL(metadata[key] as string)
      url.search = ''
      url.hash = ''
      metadata[key] = url.toString()
    } catch {
      metadata[key] = undefined
    }
  }

  for (const key of ['requestBody', 'responseBody', 'headers', 'cookies', 'body']) {
    delete metadata[key]
  }
  return breadcrumb
}
