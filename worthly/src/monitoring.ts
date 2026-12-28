import { sanitizeMonitoringBreadcrumb, sanitizeMonitoringEvent } from './lib/monitoringPrivacy'

function getSentryDsn(): string {
  return import.meta.env.VITE_SENTRY_DSN?.trim() ?? ''
}

/**
 * Load Sentry only when configured so the monitoring SDK is not part of the
 * initial application bundle for deployments that have not enabled monitoring.
 */
export async function initializeMonitoring(): Promise<void> {
  const dsn = getSentryDsn()
  if (!dsn) return

  const Sentry = await import('@sentry/react')
  Sentry.init({
    dsn,
    environment: import.meta.env.MODE,
    sendDefaultPii: false,
    tracesSampleRate: 0.05,
    beforeSend: (event) => sanitizeMonitoringEvent(event),
    beforeBreadcrumb: (breadcrumb) => sanitizeMonitoringBreadcrumb(breadcrumb),
  })
}

export function captureMonitoringException(
  error: Error,
  componentStack?: string | null,
): void {
  if (!getSentryDsn()) return

  void import('@sentry/react')
    .then(({ captureException }) => {
      captureException(
        error,
        componentStack ? { contexts: { react: { componentStack } } } : undefined,
      )
    })
    .catch(() => undefined)
}
