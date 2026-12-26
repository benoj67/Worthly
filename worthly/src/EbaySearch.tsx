import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from './components/ui/button'
import { Input } from './components/ui/input'

const API_URL = 'https://worthly-api.onrender.com'

type EbayStatus = {
  configured: boolean
  marketplace_id: string
  affiliate_tracking_configured: boolean
}

type EbayItem = {
  item_id: string | null
  title: string | null
  price: string | null
  currency: string | null
  image_url: string | null
  item_url: string | null
  condition: string | null
  seller: string | null
  shipping_cost: string | null
  item_location: string | null
  affiliate_url: string | null
  buying_options: string[]
}

type SearchResult = {
  total: number
  marketplace_id: string
  affiliate_tracking_enabled: boolean
  items: EbayItem[]
}

type Props = {
  adminToken: string
  onImported?: () => void
}

export default function EbaySearch({ adminToken, onImported }: Props) {
  const [status, setStatus] = useState<EbayStatus | null>(null)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [statusLoading, setStatusLoading] = useState(true)
  const [error, setError] = useState('')
  const [importingId, setImportingId] = useState<string | null>(null)
  const [savedIds, setSavedIds] = useState<string[]>([])
  const [importMessage, setImportMessage] = useState('')
  const requestIdRef = useRef(0)

  const loadStatus = useCallback(async () => {
    const requestId = ++requestIdRef.current
    setStatusLoading(true)
    try {
      const response = await fetch(`${API_URL}/api/admin/ebay/status`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
      if (requestId !== requestIdRef.current) return
      const data = await response.json().catch(() => null)
      if (requestId !== requestIdRef.current) return
      if (!response.ok) throw new Error(data?.detail || 'Unable to check eBay configuration.')
      setStatus(data as EbayStatus)
    } catch (err) {
      if (requestId !== requestIdRef.current) return
      setError(err instanceof Error ? err.message : 'Unable to check eBay configuration.')
    } finally {
      if (requestId === requestIdRef.current) setStatusLoading(false)
    }
  }, [adminToken])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadStatus()
    }, 0)
    return () => {
      window.clearTimeout(timer)
      requestIdRef.current += 1
    }
  }, [adminToken, loadStatus])

  async function saveListing(item: EbayItem) {
    if (
      !item.item_id ||
      !item.title ||
      !item.price ||
      !item.currency ||
      !item.item_url ||
      !item.buying_options?.includes('FIXED_PRICE')
    ) {
      setError('This listing is missing information required for catalogue import.')
      return
    }

    setImportingId(item.item_id)
    setImportMessage('')
    setError('')
    try {
      const response = await fetch(`${API_URL}/api/admin/ebay/import`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          item_id: item.item_id,
          title: item.title,
          price: item.price,
          currency: item.currency,
          buying_options: item.buying_options,
          item_url: item.item_url,
          affiliate_url: item.affiliate_url,
          image_url: item.image_url,
          condition: item.condition,
          seller: item.seller,
          shipping_cost: item.shipping_cost,
        }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.detail || 'Unable to import this listing.')
      setSavedIds((current) =>
        current.includes(item.item_id!) ? current : [...current, item.item_id!],
      )
      setImportMessage(
        `Added “${data.product_name}” to Worthly's catalogue and recorded its current price.`,
      )
      onImported?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to import this listing.')
    } finally {
      setImportingId(null)
    }
  }

  async function searchEbay(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (query.trim().length < 2) return
    setLoading(true)
    setError('')
    setResults(null)
    try {
      const params = new URLSearchParams({ q: query.trim(), limit: '20' })
      const response = await fetch(`${API_URL}/api/admin/ebay/search?${params.toString()}`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.detail || 'eBay search failed.')
      setResults(data as SearchResult)
      setStatus((current) =>
        current
          ? {
              ...current,
              affiliate_tracking_configured: Boolean(data?.affiliate_tracking_enabled),
            }
          : current,
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : 'eBay search failed.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="border-border/80 bg-card mb-8 rounded-xl border p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold tracking-tight">eBay Canada live search</h3>
          <p className="mt-1 text-sm text-(--muted)">
            Verify the production API connection and preview current Canadian listings. Credentials
            remain on the server.
          </p>
        </div>
        <Button
          variant="outline"
          type="button"
          onClick={() => void loadStatus()}
          disabled={statusLoading}
          className="rounded-xl border border-(--border) px-4 py-2 text-sm font-semibold disabled:opacity-50"
        >
          {statusLoading ? 'Checking…' : 'Refresh status'}
        </Button>
      </div>

      {status && (
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          <span
            className={`rounded-full px-3 py-1 font-semibold ${status.configured ? 'bg-[#16a36a]/10 text-[#16a36a]' : 'bg-red-500/10 text-red-500'}`}
          >
            {status.configured ? 'Credentials configured' : 'Credentials missing'}
          </span>
          <span className="rounded-full bg-(--background) px-3 py-1 text-(--muted)">
            Marketplace: {status.marketplace_id}
          </span>
          <span
            className={`rounded-full px-3 py-1 font-semibold ${status.affiliate_tracking_configured ? 'bg-[#16a36a]/10 text-[#16a36a]' : 'bg-(--background) text-(--muted)'}`}
          >
            {status.affiliate_tracking_configured
              ? 'EPN tracking configured'
              : 'EPN tracking not configured'}
          </span>
        </div>
      )}

      <form onSubmit={searchEbay} className="mt-4 flex flex-col gap-3 sm:flex-row">
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          minLength={2}
          maxLength={100}
          placeholder="Search eBay Canada, e.g. RTX 4070 Super"
          className="border-input bg-background min-w-0 flex-1 rounded-lg border px-3 py-2.5"
        />
        <Button
          type="submit"
          disabled={loading || query.trim().length < 2 || !status?.configured}
          className="rounded-xl bg-[#16a36a] px-5 py-3 font-semibold text-white disabled:opacity-50"
        >
          {loading ? 'Searching eBay…' : 'Search eBay'}
        </Button>
      </form>

      {error && (
        <p role="alert" className="mt-4 text-sm text-red-500">
          {error}
        </p>
      )}
      {importMessage && (
        <p role="status" className="mt-4 text-sm text-emerald-500">
          {importMessage}
        </p>
      )}

      {results && (
        <div className="mt-5">
          <p className="mb-3 text-sm text-(--muted)">
            {results.total.toLocaleString()} matching listings reported by eBay ·{' '}
            {results.items.length} shown · {results.marketplace_id}
          </p>
          {results.items.length === 0 ? (
            <p className="rounded-lg border border-(--border) p-3 text-sm text-(--muted)">
              No listings found for this search.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {results.items.map((item, index) => (
                <article
                  key={item.item_id || `${item.title}-${index}`}
                  className="border-border flex gap-3 rounded-lg border p-3"
                >
                  {item.image_url ? (
                    <img
                      src={item.image_url}
                      alt=""
                      loading="lazy"
                      className="h-24 w-24 shrink-0 rounded-lg bg-(--background) object-contain"
                    />
                  ) : (
                    <div className="h-24 w-24 shrink-0 rounded-lg bg-(--background)" />
                  )}
                  <div className="min-w-0">
                    <h4 className="line-clamp-2 text-sm font-semibold">
                      {item.title || 'Untitled listing'}
                    </h4>
                    <p className="mt-1 text-base font-bold">
                      {item.price && item.currency
                        ? new Intl.NumberFormat('en-CA', {
                            style: 'currency',
                            currency: item.currency,
                          }).format(Number(item.price))
                        : 'Price unavailable'}
                    </p>
                    <p className="mt-1 text-xs text-(--muted)">
                      {[
                        item.condition,
                        item.seller ? `Seller: ${item.seller}` : null,
                        item.item_location,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                    {item.item_url && (
                      <a
                        href={item.item_url}
                        target="_blank"
                        rel="noreferrer sponsored"
                        className="mt-2 inline-block text-xs font-semibold text-[#16a36a] hover:underline"
                      >
                        View eBay listing
                      </a>
                    )}
                    {item.item_id && (
                      <Button
                        variant="outline"
                        size="sm"
                        type="button"
                        onClick={() => void saveListing(item)}
                        disabled={importingId !== null || savedIds.includes(item.item_id!)}
                        className="mt-2 block rounded-lg border border-[#16a36a]/40 px-3 py-1.5 text-xs font-semibold text-[#16a36a] disabled:opacity-50"
                      >
                        {savedIds.includes(item.item_id)
                          ? 'Added to catalogue'
                          : importingId === item.item_id
                            ? 'Adding…'
                            : 'Add to catalogue'}
                      </Button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
