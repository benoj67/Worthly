import * as Sentry from '@sentry/react'

import { sanitizeMonitoringBreadcrumb, sanitizeMonitoringEvent } from './lib/monitoringPrivacy'

export function initializeMonitoring(): void {
  const dsn = import.meta.env.VITE_SENTRY_DSN?.trim()
  if (!dsn) return

  Sentry.init({
    dsn,
    environment: import.meta.env.MODE,
    sendDefaultPii: false,
    tracesSampleRate: 0.05,
    beforeSend: (event) => sanitizeMonitoringEvent(event),
    beforeBreadcrumb: (breadcrumb) => sanitizeMonitoringBreadcrumb(breadcrumb),
  })
}
