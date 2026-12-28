import * as Sentry from '@sentry/react'

type MonitorEvent = {
  request?: {
    url?: string
    headers?: Record<string, string> | undefined
    cookies?: string | undefined
    data?: unknown
  }
}

/**
 * Strip query strings and request payload metadata before any event leaves the browser.
 * Search terms and form contents should not be included in error reports.
 */
export function sanitizeMonitoringEvent<T extends MonitorEvent>(event: T): T {
  const request = event.request
  if (!request) return event

  if (request.url) {
    try {
      const url = new URL(request.url)
      url.search = ''
      url.hash = ''
      request.url = url.toString()
    } catch {
      request.url = undefined
    }
  }

  delete request.headers
  delete request.cookies
  delete request.data
  return event
}

export function initializeMonitoring(): void {
  const dsn = import.meta.env.VITE_SENTRY_DSN?.trim()
  if (!dsn) return

  Sentry.init({
    dsn,
    environment: import.meta.env.MODE,
    sendDefaultPii: false,
    tracesSampleRate: 0.05,
    beforeSend: (event) => sanitizeMonitoringEvent(event),
  })
}
