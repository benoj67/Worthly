import { useEffect, useState } from 'react'
import { trackAffiliateClick } from './api/products'
import { Button } from './components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './components/ui/select'

const API_URL = 'https://worthly-api.onrender.com'
const PAGE_SIZE = 10

type AmazonItem = {
  asin: string
  title: string
  price: string | null
  currency: string
  image_url: string | null
  item_url: string
  condition: string | null
  seller: string | null
  availability: string | null
  in_stock: boolean
}

type SearchResult = {
  total: number
  limit: number
  offset: number
  marketplace: string
  affiliate_tracking_enabled: boolean
  items: AmazonItem[]
}

type Props = { query: string }

function formatPrice(price: string | null, currency: string) {
  if (price === null) return 'Price unavailable'
  const amount = Number(price)
  if (!Number.isFinite(amount)) return 'Price unavailable'
  return new Intl.NumberFormat('en-CA', { style: 'currency', currency }).format(amount)
}

export default function LiveAmazonSearch({ query }: Props) {
  const [results, setResults] = useState<SearchResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [offset, setOffset] = useState(0)
  const [sort, setSort] = useState('bestMatch')

  useEffect(() => {
    queueMicrotask(() => {
      setOffset(0)
      setResults(null)
      setError('')
    })
  }, [query])

  useEffect(() => {
    const normalizedQuery = query.trim()
    if (normalizedQuery.length < 2) {
      queueMicrotask(() => {
        setResults(null)
        setError('')
        setLoading(false)
      })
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
        const response = await fetch(`${API_URL}/api/amazon/search?${params.toString()}`, { signal: controller.signal })
        const data = await response.json().catch(() => null)
        if (!response.ok) throw new Error(data?.detail || 'Live Amazon.ca search is temporarily unavailable.')
        setResults(data as SearchResult)
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Live Amazon.ca search is temporarily unavailable.')
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }, 400)
    return () => {
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [query, offset, sort])

  if (query.trim().length < 2) return null

  const firstResult = results ? results.offset + 1 : 0
  const lastResult = results ? Math.min(results.offset + results.items.length, results.total) : 0
  const hasPrevious = Boolean(results && results.offset > 0)
  const hasNext = Boolean(results && results.offset + results.items.length < results.total && results.offset < 90)

  return (
    <section className="mx-auto max-w-7xl px-5 pb-6 lg:px-8" aria-live="polite" aria-busy={loading}>
      <div className="rounded-2xl border border-border/80 bg-card p-5 shadow-sm sm:p-7">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-primary">Live marketplace results</p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight">Amazon.ca products for “{query.trim()}”</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Current Amazon Canada product offers alongside Worthly’s eBay listings.</p>
          </div>
          {results && <span className="text-xs text-muted-foreground">{results.total.toLocaleString()} results · Amazon.ca</span>}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">Amazon item prices are shown separately from shipping and taxes.</p>
          <div className="flex items-center gap-2">
            <label className="text-sm text-muted-foreground" htmlFor="amazon-sort">Sort</label>
            <Select value={sort} onValueChange={(value: string | null) => { setSort(value ?? 'bestMatch'); setOffset(0) }}>
              <SelectTrigger id="amazon-sort" aria-label="Sort Amazon results" className="w-44">
                <SelectValue placeholder="Sort results" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="bestMatch">Best match</SelectItem>
                <SelectItem value="price">Lowest item price</SelectItem>
                <SelectItem value="newest">Newest arrivals</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {loading && <div role="status" aria-live="polite" className="mt-5 flex items-center gap-2 text-sm text-muted-foreground"><span className="size-2 animate-pulse rounded-full bg-primary" aria-hidden="true" />{results ? 'Updating Amazon offers…' : 'Searching Amazon Canada…'}</div>}
        {error && <p role="alert" className="mt-5 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{error}{results ? ' Showing the last successfully loaded results.' : ''}</p>}
        {!loading && !error && results?.items.length === 0 && <p className="mt-5 rounded-xl border border-border p-4 text-sm text-muted-foreground">No current Amazon.ca products matched this search.</p>}

        {!results && loading && <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">{Array.from({ length: 6 }, (_, index) => <div key={index} className="overflow-hidden rounded-2xl border border-border/80"><div className="h-44 animate-pulse bg-muted/60" /><div className="space-y-3 p-4"><div className="h-4 w-4/5 animate-pulse rounded bg-muted" /><div className="h-6 w-1/3 animate-pulse rounded bg-muted" /><div className="h-9 w-28 animate-pulse rounded-lg bg-muted" /></div></div>)}</div>}

        {results && results.items.length > 0 && <>
          <p className="mt-4 text-xs text-muted-foreground">Showing {firstResult.toLocaleString()}–{lastResult.toLocaleString()} of {results.total.toLocaleString()} products</p>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {results.items.map((item) => <article key={item.asin} className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border/80 bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lg">
              {item.image_url ? <img src={item.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-44 w-full shrink-0 bg-muted/40 object-contain p-5 transition-transform duration-300 group-hover:scale-[1.03]" /> : <div className="flex h-44 items-center justify-center bg-muted/40 text-xs text-muted-foreground">Image unavailable</div>}
              <div className="flex min-w-0 flex-1 flex-col p-4">
                <h3 className="line-clamp-2 min-h-10 text-sm font-semibold leading-5">{item.title}</h3>
                <div className="mt-2"><p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Item price</p><p className="mt-0.5 text-lg font-bold tracking-tight text-foreground">{formatPrice(item.price, item.currency)}</p></div>
                <p className="mt-1 text-xs text-muted-foreground">{item.availability === 'OUT_OF_STOCK' ? 'Currently unavailable' : item.in_stock ? 'Available on Amazon.ca' : 'Availability not confirmed'}</p>
                <p className="mt-1 text-xs text-muted-foreground">{[item.condition, item.seller ? `Sold by ${item.seller}` : null].filter(Boolean).join(' · ')}</p>
                <a href={item.item_url} onClick={() => trackAffiliateClick({ retailer: 'Amazon.ca', placement: 'amazon_search' })} target="_blank" rel="noopener noreferrer sponsored" className="mt-3 inline-flex min-h-10 items-center justify-center gap-2 self-start rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">View on Amazon <span aria-hidden="true">↗</span></a>
              </div>
            </article>)}
          </div>
          <div className="mt-5 flex items-center justify-between gap-3">
            <Button type="button" variant="outline" disabled={!hasPrevious || loading} onClick={() => setOffset((current) => Math.max(0, current - PAGE_SIZE))}>Previous</Button>
            <span className="text-xs text-muted-foreground">Page {Math.floor((results.offset || 0) / PAGE_SIZE) + 1}</span>
            <Button type="button" variant="outline" disabled={!hasNext || loading} onClick={() => setOffset((current) => current + PAGE_SIZE)}>Next products</Button>
          </div>
          <p className="mt-4 text-xs text-muted-foreground">Prices and availability may change. Worthly may earn a commission from eligible Amazon purchases.</p>
        </>}
      </div>
    </section>
  )
}
