import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from './components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card'

const API_URL = 'https://worthly-api.onrender.com'

type ClickSummary = {
  last_7_days: number
  last_30_days: number
  by_retailer_30_days: { retailer: string; clicks: number }[]
  by_placement_30_days: { placement: string; clicks: number }[]
  top_products_30_days: { product_id: number; product_name: string; clicks: number }[]
}

type Props = {
  adminToken: string
  refreshKey?: number
}

export default function AffiliateClickAnalytics({ adminToken, refreshKey = 0 }: Props) {
  const [summary, setSummary] = useState<ClickSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const requestIdRef = useRef(0)

  const loadSummary = useCallback(async () => {
    const requestId = ++requestIdRef.current
    setLoading(true)
    setError('')
    try {
      const response = await fetch(`${API_URL}/api/admin/affiliate-clicks/summary`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
      if (requestId !== requestIdRef.current) return
      const data = await response.json().catch(() => null)
      if (requestId !== requestIdRef.current) return
      if (!response.ok) throw new Error(data?.detail || 'Unable to load affiliate click analytics.')
      setSummary(data as ClickSummary)
    } catch (err) {
      if (requestId !== requestIdRef.current) return
      setError(err instanceof Error ? err.message : 'Unable to load affiliate click analytics.')
    } finally {
      if (requestId === requestIdRef.current) setLoading(false)
    }
  }, [adminToken])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadSummary()
    }, 0)
    return () => {
      window.clearTimeout(timer)
      requestIdRef.current += 1
    }
  }, [adminToken, refreshKey, loadSummary])

  return (
    <Card className="mb-8">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle>Affiliate performance</CardTitle>
          <CardDescription className="mt-1">
            Outbound retailer clicks recorded by Worthly. These are click counts, not confirmed
            purchases or commissions.
          </CardDescription>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => void loadSummary()}
          disabled={loading}
        >
          {loading ? 'Refreshing…' : 'Refresh analytics'}
        </Button>
      </CardHeader>
      <CardContent>
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
        {loading && !summary && (
          <p className="text-muted-foreground text-sm">Loading affiliate activity…</p>
        )}
        {summary && (
          <>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="border-border rounded-lg border p-3">
                <dt className="text-muted-foreground text-xs">Clicks · 7 days</dt>
                <dd className="mt-1 text-2xl font-bold tabular-nums">
                  {summary.last_7_days.toLocaleString()}
                </dd>
              </div>
              <div className="border-border rounded-lg border p-3">
                <dt className="text-muted-foreground text-xs">Clicks · 30 days</dt>
                <dd className="mt-1 text-2xl font-bold tabular-nums">
                  {summary.last_30_days.toLocaleString()}
                </dd>
              </div>
            </dl>
            <div className="mt-5 grid gap-5 lg:grid-cols-3">
              <div>
                <h4 className="text-sm font-semibold">By retailer · 30 days</h4>
                {summary.by_retailer_30_days.length ? (
                  <ul className="mt-2 space-y-2">
                    {summary.by_retailer_30_days.map((item) => (
                      <li
                        key={item.retailer}
                        className="flex items-center justify-between gap-3 text-sm"
                      >
                        <span className="text-muted-foreground truncate">{item.retailer}</span>
                        <span className="font-semibold tabular-nums">
                          {item.clicks.toLocaleString()}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-muted-foreground mt-2 text-sm">
                    No outbound clicks recorded yet.
                  </p>
                )}
              </div>
              <div>
                <h4 className="text-sm font-semibold">By placement · 30 days</h4>
                {summary.by_placement_30_days.length ? (
                  <ul className="mt-2 space-y-2">
                    {summary.by_placement_30_days.map((item) => (
                      <li
                        key={item.placement}
                        className="flex items-center justify-between gap-3 text-sm"
                      >
                        <span className="text-muted-foreground truncate">
                          {item.placement === 'ebay_search'
                            ? 'Live eBay search'
                            : 'Product comparison'}
                        </span>
                        <span className="font-semibold tabular-nums">
                          {item.clicks.toLocaleString()}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-muted-foreground mt-2 text-sm">No placement data yet.</p>
                )}
              </div>
              <div>
                <h4 className="text-sm font-semibold">Top products · 30 days</h4>
                {summary.top_products_30_days.length ? (
                  <ul className="mt-2 space-y-2">
                    {summary.top_products_30_days.map((item) => (
                      <li
                        key={item.product_id}
                        className="flex items-center justify-between gap-3 text-sm"
                      >
                        <span className="text-muted-foreground truncate">{item.product_name}</span>
                        <span className="font-semibold tabular-nums">
                          {item.clicks.toLocaleString()}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-muted-foreground mt-2 text-sm">
                    Product-linked clicks will appear here.
                  </p>
                )}
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
