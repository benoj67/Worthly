# Optional frontend error monitoring

Worthly supports Sentry for production frontend error reporting. Monitoring is disabled unless
`VITE_SENTRY_DSN` is configured in the Cloudflare build environment.

## Enable it

1. Create a Sentry project for the Worthly browser application.
2. Add the project's browser DSN as the `VITE_SENTRY_DSN` build environment variable in Cloudflare.
3. Redeploy the Worker.

The DSN is a public client identifier, not an authentication secret. Never place Sentry auth tokens
or other server credentials in a `VITE_*` variable.

## Privacy defaults

- Monitoring sends no default personally identifiable information.
- A low 5% trace sample rate limits telemetry volume.
- Before an error event is sent, URL query strings and fragments are removed.
- Request headers, cookies, and request bodies are removed.
- Monitoring does not initialize when the DSN is absent.

The app-level error boundary shows a recovery message if a React rendering error escapes local
component handling. The Sentry SDK is dynamically imported only when a DSN is configured, so
unconfigured deployments do not load the monitoring SDK into the initial application bundle. Until a DSN is configured, the boundary still works locally but events are
not sent to Sentry.
