const DEFAULT_API_URL = 'https://worthly-api.onrender.com'

type ApiEnvironment = {
  VITE_API_URL?: string
}

const configuredApiUrl = (
  import.meta as ImportMeta & { env?: ApiEnvironment }
).env?.VITE_API_URL

export const API_BASE_URL = (
  configuredApiUrl?.trim() || DEFAULT_API_URL
).replace(/\/+$/, '')

export function apiUrl(path: string): string {
  return `${API_BASE_URL}/${path.replace(/^\/+/, '')}`
}

type ApiRequestOptions = RequestInit & {
  fallbackMessage: string
  errorMessage?: (status: number, serverDetail?: string) => string
}

/**
 * Fetch a JSON API response with consistent URL handling and safe error messages.
 * Network errors and AbortErrors intentionally propagate to the caller.
 */
export async function requestJson<T>(
  path: string,
  options: ApiRequestOptions,
): Promise<T> {
  const { fallbackMessage, errorMessage, ...requestOptions } = options
  const response = await fetch(apiUrl(path), requestOptions)

  if (!response.ok) {
    let serverDetail: string | undefined

    try {
      const body: unknown = await response.json()
      if (
        body !== null &&
        typeof body === 'object' &&
        'detail' in body &&
        typeof body.detail === 'string'
      ) {
        serverDetail = body.detail
      }
    } catch {
      // Non-JSON error responses use the caller's stable fallback message.
    }

    const message = errorMessage
      ? errorMessage(response.status, serverDetail)
      : serverDetail || fallbackMessage

    throw new Error(message)
  }

  if (response.status === 204) {
    return undefined as T
  }

  return response.json() as Promise<T>
}
