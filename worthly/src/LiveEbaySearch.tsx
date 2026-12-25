import { useEffect, useState } from 'react'
import { trackAffiliateClick } from './api/products'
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
  const [condition, setCondition] = useState('')
  const [buyingOption, setBuyingOption] = useState('')
  const [itemLocation, setItemLocation] = useState('')
  const [minPrice, setMinPrice] = useState('')
  const [maxPrice, setMaxPrice] = useState('')
  const [freeShipping, setFreeShipping] = useState(false)
  const activeFilterCount = [condition, buyingOption, itemLocation, minPrice, maxPrice, freeShipping ? 'free' : ''].filter(Boolean).length
  const invalidPriceRange = minPrice !== '' && maxPrice !== '' && Number(minPrice) > Number(maxPrice)

  useEffect(() => {
    queueMicrotask(() => {
      setOffset(0)
      setResults(null)
      setError('')
    })
  }, [query])

  useEffect(() => {
    const normalizedQuery = query.trim()
    if (normalizedQuery.length < 2 || invalidPriceRange) {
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
        if (condition) params.set('condition', condition)
        if (buyingOption) params.set('buying_option', buyingOption)
        if (itemLocation) params.set('item_location', itemLocation)
        if (minPrice.trim()) params.set('min_price', minPrice.trim())
        if (maxPrice.trim()) params.set('max_price', maxPrice.trim())
        if (freeShipping) params.set('free_shipping', 'true')
        const response = await fetch(`${API_URL}/api/ebay/search?${params.toString()}`, {
          signal: controller.signal,
        })
        const data = await response.json().catch(() => null)
        if (!response.ok) throw new Error(data?.detail || 'Live eBay search is temporarily unavailable.')
        setResults(data as SearchResult)
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Live eBay search is temporarily unavailable.')
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }, 350)

    return () => {
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [query, offset, sort, condition, buyingOption, itemLocation, minPrice, maxPrice, freeShipping, invalidPriceRange])

  if (query.trim().length < 2) return null

  const firstResult = results ? results.offset + 1 : 0
  const lastResult = results ? Math.min(results.offset + results.items.length, results.total) : 0
  const hasPrevious = Boolean(results && results.offset > 0)
  const hasNext = Boolean(results && results.offset < 200 && results.offset + results.items.length < results.total)

  function clearFilters() {
    setCondition('')
    setBuyingOption('')
    setItemLocation('')
    setMinPrice('')
    setMaxPrice('')
    setFreeShipping(false)
    setOffset(0)
  }

  return (
    <section className="mx-auto max-w-7xl px-5 pb-6 lg:px-8" aria-live="polite" aria-busy={loading}>
      <div className="rounded-2xl border border-border/80 bg-card p-5 shadow-sm sm:p-7">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-primary">Live marketplace results</p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight">eBay Canada listings for “{query.trim()}”</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Search current Canadian eBay listings alongside Worthly’s growing product catalogue.</p>
          </div>
          {results && <span className="text-xs text-muted-foreground">{results.total.toLocaleString()} results · {results.marketplace_id}</span>}
        </div>


        <div className="mt-4 rounded-xl border border-border bg-muted/20 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div><h3 className="text-sm font-semibold">Refine listings</h3><p className="text-xs text-muted-foreground">{activeFilterCount ? activeFilterCount + ' filters active' : 'Narrow results by price, condition, and delivery details.'}</p></div>
            {activeFilterCount > 0 && <Button type="button" size="sm" variant="ghost" onClick={clearFilters}>Clear filters</Button>}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5"><label htmlFor="ebay-condition" className="text-xs font-medium text-muted-foreground">Condition</label>
              <Select value={condition || 'any'} onValueChange={(value: string | null) => { setCondition(value === 'any' ? '' : value ?? ''); setOffset(0) }}>
                <SelectTrigger id="ebay-condition" aria-label="Filter by condition"><SelectValue placeholder="Any condition" /></SelectTrigger>
                <SelectContent><SelectItem value="any">Any condition</SelectItem><SelectItem value="NEW">New</SelectItem><SelectItem value="USED">Used</SelectItem></SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><label htmlFor="ebay-format" className="text-xs font-medium text-muted-foreground">Buying format</label>
              <Select value={buyingOption || 'any'} onValueChange={(value: string | null) => { setBuyingOption(value === 'any' ? '' : value ?? ''); setOffset(0) }}>
                <SelectTrigger id="ebay-format" aria-label="Filter by buying format"><SelectValue placeholder="Any format" /></SelectTrigger>
                <SelectContent><SelectItem value="any">Any format</SelectItem><SelectItem value="FIXED_PRICE">Buy It Now</SelectItem><SelectItem value="AUCTION">Auction</SelectItem></SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><label htmlFor="ebay-location" className="text-xs font-medium text-muted-foreground">Item location</label>
              <Select value={itemLocation || 'any'} onValueChange={(value: string | null) => { setItemLocation(value === 'any' ? '' : value ?? ''); setOffset(0) }}>
                <SelectTrigger id="ebay-location" aria-label="Filter by item location"><SelectValue placeholder="Any location" /></SelectTrigger>
                <SelectContent><SelectItem value="any">Any location</SelectItem><SelectItem value="CA">Located in Canada</SelectItem></SelectContent>
              </Select>
            </div>
            <div className="flex items-end pb-2"><label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={freeShipping} onChange={(event) => { setFreeShipping(event.target.checked); setOffset(0) }} className="size-4 accent-primary" /> Free shipping</label></div>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_2fr] sm:items-end">
            <div className="space-y-1.5"><label htmlFor="ebay-min-price" className="text-xs font-medium text-muted-foreground">Minimum price (CAD)</label><input id="ebay-min-price" type="number" min="0" max="1000000" step="0.01" inputMode="decimal" value={minPrice} onChange={(event) => { setMinPrice(event.target.value); setOffset(0) }} placeholder="No minimum" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" /></div>
            <div className="space-y-1.5"><label htmlFor="ebay-max-price" className="text-xs font-medium text-muted-foreground">Maximum price (CAD)</label><input id="ebay-max-price" type="number" min="0" max="1000000" step="0.01" inputMode="decimal" value={maxPrice} onChange={(event) => { setMaxPrice(event.target.value); setOffset(0) }} placeholder="No maximum" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" /></div>
            <p className="pb-2 text-xs text-muted-foreground">Price limits are applied in CAD by eBay. Shipping is separate unless you select free shipping.</p>
          </div>
          {invalidPriceRange && <p role="alert" className="mt-2 text-xs text-destructive">Minimum price must be less than or equal to maximum price.</p>}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <label className="text-sm text-muted-foreground" htmlFor="ebay-sort">Sort listings</label>
          <Select value={sort} onValueChange={(value: string | null) => {
            setSort(value ?? 'bestMatch')
            setOffset(0)
          }}>
            <SelectTrigger id="ebay-sort" aria-label="Sort eBay listings" className="w-full sm:w-56">
              <SelectValue placeholder="Sort listings" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="bestMatch">Best match</SelectItem>
              <SelectItem value="price">Lowest item price</SelectItem>
              <SelectItem value="newlyListed">Newest listings</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {sort === 'price' && (
          <p className="mt-2 text-xs text-muted-foreground">
            eBay sorts this order by item price. Shipping estimates are displayed separately when available and may vary by delivery address.
          </p>
        )}

        {loading && (
          <div role="status" aria-live="polite" className="mt-5 flex items-center gap-2 text-sm text-muted-foreground">
            <span className="size-2 animate-pulse rounded-full bg-primary" aria-hidden="true" />
            {results ? 'Updating listings — keeping the previous results visible…' : 'Searching current eBay Canada listings…'}
          </div>
        )}
        {error && (
          <p role="alert" className="mt-5 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
            {error}{results ? ' Showing the last successfully loaded listings.' : ''}
          </p>
        )}
        {!loading && !error && results?.items.length === 0 && (
          <p className="mt-5 rounded-xl border border-border p-4 text-sm text-muted-foreground">No current eBay listings matched this search.</p>
        )}

        {!results && loading && (
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => (
              <div key={index} className="overflow-hidden rounded-2xl border border-border/80">
                <div className="h-44 animate-pulse bg-muted/60" />
                <div className="space-y-3 p-4">
                  <div className="h-4 w-4/5 animate-pulse rounded bg-muted" />
                  <div className="h-6 w-1/3 animate-pulse rounded bg-muted" />
                  <div className="h-3 w-2/3 animate-pulse rounded bg-muted" />
                  <div className="h-9 w-28 animate-pulse rounded-lg bg-muted" />
                </div>
              </div>
            ))}
          </div>
        )}

        {results && results.items.length > 0 && (
          <>
            <p className="mt-4 text-xs text-muted-foreground">
              Showing {firstResult.toLocaleString()}–{lastResult.toLocaleString()} of {results.total.toLocaleString()} listings
            </p>
            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {results.items.map((item, index) => (
                <article key={item.item_id || `${item.title}-${index}`} className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border/80 bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lg">
                  {item.image_url ? (
                    <img src={item.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-44 w-full shrink-0 bg-muted/40 object-contain p-5 transition-transform duration-300 group-hover:scale-[1.03]" />
                  ) : (
                    <div className="flex h-44 w-full items-center justify-center bg-muted/40 text-muted-foreground" aria-hidden="true"><span className="text-xs">Image unavailable</span></div>
                  )}
                  <div className="min-w-0 flex flex-1 flex-col p-4">
                    <h3 className="line-clamp-2 min-h-10 text-sm font-semibold leading-5">{item.title || 'Untitled listing'}</h3>
                    <div className="mt-2">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Item price</p>
                    <p className="mt-0.5 text-lg font-bold tracking-tight text-foreground">
                      {item.price && item.currency
                        ? new Intl.NumberFormat('en-CA', { style: 'currency', currency: item.currency }).format(Number(item.price))
                        : 'Price unavailable'}
                    </p>
                    </div>
                    {item.shipping_cost !== null && item.shipping_cost !== undefined && item.currency ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        eBay shipping estimate: {new Intl.NumberFormat('en-CA', { style: 'currency', currency: item.currency }).format(Number(item.shipping_cost))}
                      </p>
                    ) : (
                      <p className="mt-1 text-xs text-muted-foreground">Shipping estimate unavailable — check eBay checkout.</p>
                    )}
                    <p className="mt-1 text-xs text-muted-foreground">
                      {[item.condition, item.seller ? `Seller: ${item.seller}` : null, item.item_location].filter(Boolean).join(' · ')}
                    </p>
                    {item.item_url && (
                      <a href={item.item_url} onClick={() => trackAffiliateClick({ retailer: 'eBay Canada', placement: 'ebay_search' })} target="_blank" rel="noopener noreferrer sponsored" className="mt-3 inline-flex min-h-10 items-center justify-center gap-2 self-start rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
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
