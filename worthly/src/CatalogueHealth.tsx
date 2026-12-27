import { Alert, AlertDescription } from './components/ui/alert'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from './components/ui/button'

type CatalogueHealthData = {
  products: number
  retailers: number
  active_offers: number
  inactive_offers: number
  price_records: number
  products_missing_images: number
  products_missing_identifiers: number
  products_with_stale_prices_7d: number
  latest_price_at: string | null
  latest_offer_update_at: string | null
}

type Props = {
  adminToken: string
  refreshKey?: number
}

const API_URL = 'https://worthly-api.onrender.com'

function formatDate(value: string | null) {
  if (!value) return 'No data yet'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Unknown' : date.toLocaleString()
}

export default function CatalogueHealth({ adminToken, refreshKey = 0 }: Props) {
  const [health, setHealth] = useState<CatalogueHealthData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const requestIdRef = useRef(0)

  const loadHealth = useCallback(async () => {
    const requestId = ++requestIdRef.current
    setLoading(true)
    setError('')
    try {
      const response = await fetch(`${API_URL}/api/admin/catalogue-health`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
      if (requestId !== requestIdRef.current) return
      const data = await response.json().catch(() => null)
      if (requestId !== requestIdRef.current) return
      if (!response.ok) throw new Error(data?.detail || 'Unable to load catalogue health.')
      setHealth(data as CatalogueHealthData)
    } catch (err) {
      if (requestId !== requestIdRef.current) return
      setError(err instanceof Error ? err.message : 'Unable to load catalogue health.')
    } finally {
      if (requestId === requestIdRef.current) setLoading(false)
    }
  }, [adminToken])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadHealth()
    }, 0)
    return () => {
      window.clearTimeout(timer)
      requestIdRef.current += 1
    }
  }, [adminToken, refreshKey, loadHealth])

  const metrics = health
    ? ([
        ['Products', health.products],
        ['Retailers', health.retailers],
        ['Active offers', health.active_offers],
        ['Price records', health.price_records],
        ['Products missing images', health.products_missing_images],
        ['Products missing identifiers', health.products_missing_identifiers],
        ['Products with prices older than 7 days', health.products_with_stale_prices_7d],
        ['Inactive offers', health.inactive_offers],
      ] as const)
    : []

  return (
    <section className="border-border/80 bg-card mb-8 rounded-xl border p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold tracking-tight">Catalogue health</h3>
          <p className="mt-1 text-sm text-(--muted)">
            Live database coverage and price-freshness indicators.
          </p>
        </div>
        <Button
          variant="outline"
          type="button"
          onClick={() => void loadHealth()}
          disabled={loading}
          className="rounded-xl border border-(--border) px-4 py-2 text-sm font-semibold disabled:opacity-50"
        >
          {loading ? 'Refreshing…' : 'Refresh health'}
        </Button>
      </div>

      {error && (
        <Alert variant="destructive" className="mt-4">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {health && (
        <>
          <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {metrics.map(([label, value]) => (
              <div key={label} className="rounded-lg border border-(--border) p-3">
                <dt className="text-xs text-(--muted)">{label}</dt>
                <dd className="mt-1 text-2xl font-bold tabular-nums">{value.toLocaleString()}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
            <p>
              <span className="text-(--muted)">Latest price observation:</span>{' '}
              {formatDate(health.latest_price_at)}
            </p>
            <p>
              <span className="text-(--muted)">Latest offer update:</span>{' '}
              {formatDate(health.latest_offer_update_at)}
            </p>
          </div>
          {health.products === 0 && (
            <p className="mt-4 rounded-lg border border-(--border) p-3 text-sm">
              Your catalogue is empty. Add a retailer, then import an approved product feed to start
              populating Worthly with real products and prices.
            </p>
          )}
        </>
      )}
    </section>
  )
}
