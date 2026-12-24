import { useEffect, useState } from 'react'
import { Button } from './components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './components/ui/select'

const API_URL = 'https://worthly-api.onrender.com'
const PAGE_SIZE = 20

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
}

type SearchResult = {
  total: number
  limit: number
  offset: number
  marketplace_id: string
  affiliate_tracking_enabled: boolean
  items: EbayItem[]
}

type Props = {
  query: string
}

export default function LiveEbaySearch({ query }: Props) {
  const [results, setResults] = useState<SearchResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [offset, setOffset] = useState(0)
  const [sort, setSort] = useState('bestMatch')

  useEffect(() => {
    setOffset(0)
    setResults(null)
    setError('')
  }, [query])

  useEffect(() => {
    const normalizedQuery = query.trim()
    if (normalizedQuery.length < 2) {
      setResults(null)
      setError('')
      setLoading(false)
      return
    }

    const controller = new AbortController()
    const timeout = window.setTimeout(async () => {
      setLoading(true)
      setError('')
      try {
        const params = new URLSearchParams({
          q: normalizedQuery,
          limit: String(PAGE_SIZE),
          offset: String(offset),
          sort,
        })
        const response = await fetch(`${API_URL}/api/ebay/search?${params.toString()}`, {
          signal: controller.signal,
        })
        const data = await response.json().catch(() => null)
        if (!response.ok) throw new Error(data?.detail || 'Live eBay search is temporarily unavailable.')
        setResults(data as SearchResult)
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Live eBay search is temporarily unavailable.')
          setResults(null)
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }, 350)

    return () => {
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [query, offset, sort])

  if (query.trim().length < 2) return null

  const firstResult = results ? results.offset + 1 : 0
  const lastResult = results ? Math.min(results.offset + results.items.length, results.total) : 0
  const hasPrevious = Boolean(results && results.offset > 0)
  const hasNext = Boolean(results && results.offset < 200 && results.offset + results.items.length < results.total)

  return (
    <section className="mx-auto max-w-7xl px-5 pb-8 lg:px-8" aria-live="polite">
      <div className="rounded-2xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-[#16a36a]">Live marketplace results</p>
            <h2 className="mt-1 text-xl font-bold">eBay Canada listings for “{query.trim()}”</h2>
            <p className="mt-1 text-sm text-muted-foreground">Search current Canadian eBay listings alongside Worthly’s growing product catalogue.</p>
          </div>
          {results && <span className="text-xs text-muted-foreground">{results.total.toLocaleString()} results · {results.marketplace_id}</span>}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <label className="text-sm text-muted-foreground" htmlFor="ebay-sort">Sort listings</label>
          <Select value={sort} onValueChange={(value) => {
            setSort(value ?? 'bestMatch')
            setOffset(0)
          }}>
            <SelectTrigger id="ebay-sort" aria-label="Sort eBay listings" className="w-full sm:w-56">
              <SelectValue placeholder="Sort listings" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="bestMatch">Best match</SelectItem>
              <SelectItem value="price">Lowest total cost</SelectItem>
              <SelectItem value="newlyListed">Newest listings</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {sort === 'price' && (
          <p className="mt-2 text-xs text-muted-foreground">
            eBay ranks this order by item price plus shipping where available. Delivery costs can vary by address.
          </p>
        )}

        {loading && <p className="mt-5 text-sm text-muted-foreground">Searching current eBay Canada listings…</p>}
        {error && <p role="status" className="mt-5 rounded-xl bg-muted p-4 text-sm text-muted-foreground">{error}</p>}
        {!loading && !error && results?.items.length === 0 && (
          <p className="mt-5 rounded-xl border border-border p-4 text-sm text-muted-foreground">No current eBay listings matched this search.</p>
        )}

        {results && results.items.length > 0 && (
          <>
            <p className="mt-4 text-xs text-muted-foreground">
              Showing {firstResult.toLocaleString()}–{lastResult.toLocaleString()} of {results.total.toLocaleString()} listings
            </p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {results.items.map((item, index) => (
                <article key={item.item_id || `${item.title}-${index}`} className="flex min-w-0 gap-3 rounded-xl border border-border p-3">
                  {item.image_url ? (
                    <img src={item.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-24 w-24 shrink-0 rounded-lg bg-muted object-contain" />
                  ) : (
                    <div className="h-24 w-24 shrink-0 rounded-lg bg-muted" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <h3 className="line-clamp-2 text-sm font-semibold">{item.title || 'Untitled listing'}</h3>
                    <p className="mt-1 text-base font-bold">
                      {item.price && item.currency
                        ? new Intl.NumberFormat('en-CA', { style: 'currency', currency: item.currency }).format(Number(item.price))
                        : 'Price unavailable'}
                    </p>
                    {item.shipping_cost !== null && item.shipping_cost !== undefined && item.currency && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        eBay shipping estimate: {new Intl.NumberFormat('en-CA', { style: 'currency', currency: item.currency }).format(Number(item.shipping_cost))}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-muted-foreground">
                      {[item.condition, item.seller ? `Seller: ${item.seller}` : null, item.item_location].filter(Boolean).join(' · ')}
                    </p>
                    {item.item_url && (
                      <a href={item.item_url} target="_blank" rel="noopener noreferrer sponsored" className="mt-2 inline-block text-xs font-semibold text-[#16a36a] hover:underline">
                        View on eBay <span aria-hidden="true">↗</span>
                      </a>
                    )}
                  </div>
                </article>
              ))}
            </div>
            <div className="mt-5 flex items-center justify-between gap-3">
              <Button type="button" variant="outline" disabled={!hasPrevious || loading} onClick={() => setOffset((current) => Math.max(0, current - PAGE_SIZE))}>
                Previous
              </Button>
              <span className="text-xs text-muted-foreground">Page {Math.floor((results.offset || 0) / PAGE_SIZE) + 1}</span>
              <Button type="button" variant="outline" disabled={!hasNext || loading} onClick={() => setOffset((current) => current + PAGE_SIZE)}>
                Next listings
              </Button>
            </div>
            <p className="mt-4 text-xs text-muted-foreground">
              Prices and availability may change. {results.affiliate_tracking_enabled ? 'Worthly may earn a commission from eligible purchases.' : ''}
            </p>
          </>
        )}
      </div>
    </section>
  )
}
