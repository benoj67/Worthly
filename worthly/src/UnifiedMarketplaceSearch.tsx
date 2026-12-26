import { useEffect, useMemo, useRef, useState } from 'react'
import { trackAffiliateClick } from './api/products'
import { Badge } from './components/ui/badge'
import { Button } from './components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './components/ui/select'

const API_URL = 'https://worthly-api.onrender.com'

type MarketplaceOffer = {
  id: string
  retailer: string
  productId?: number
  source?: string
  recordedAt?: string | null
  sourceUpdatedAt?: string | null
  title: string
  price: number | null
  currency: string
  imageUrl: string | null
  url: string | null
  condition: string | null
  seller: string | null
  shipping: number | null
  availability: string | null
  placement: 'ebay_search' | 'amazon_search' | 'product_comparison'
}

type ProviderState = 'loading' | 'ready' | 'error'

type PreviousSearch = { query: string; offers: MarketplaceOffer[] }

function OfferImage({ src, title }: { src: string | null; title: string }) {
  const [failed, setFailed] = useState(false)

  if (!src || failed) {
    return <div className="flex h-32 items-center justify-center sm:h-44 bg-muted/30 px-4 text-center text-xs text-muted-foreground" role="img" aria-label={`Image unavailable for ${title}`}>Image unavailable</div>
  }

  return <img src={src} alt={`${title} product`} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-32 w-full bg-muted/30 object-contain p-3 sm:h-44 sm:p-5" />
}

function safeRetailerUrl(value: string | null) {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null
  } catch {
    return null
  }
}

function verificationFreshness(value: string | null | undefined) {
  if (!value) return { label: 'Verification date unavailable', tone: 'muted' as const }
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp)) return { label: 'Verification date unavailable', tone: 'muted' as const }
  const ageHours = Math.max(0, Date.now() - timestamp) / (60 * 60 * 1000)
  if (ageHours <= 24) return { label: 'Recently verified', tone: 'fresh' as const }
  if (ageHours <= 24 * 7) return { label: 'Verified within 7 days', tone: 'recent' as const }
  return { label: 'Verification may be out of date', tone: 'stale' as const }
}

function money(value: number | null, currency: string) {
  if (value === null || !Number.isFinite(value)) return 'Price unavailable'
  try {
    return new Intl.NumberFormat('en-CA', { style: 'currency', currency }).format(value)
  } catch {
    return `${value.toFixed(2)} ${currency}`
  }
}

export default function UnifiedMarketplaceSearch({ query }: { query: string }) {
  const [offers, setOffers] = useState<MarketplaceOffer[]>([])
  const lastSuccessfulSearch = useRef<PreviousSearch>({ query: '', offers: [] })
  const [providerState, setProviderState] = useState<Record<string, ProviderState>>({
    'eBay Canada': 'loading',
    'Amazon.ca': 'loading',
    'Worthly catalogue': 'loading',
  })
  const [providerErrors, setProviderErrors] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [sort, setSort] = useState('bestMatch')
  const [retailer, setRetailer] = useState('all')
  const [retryCount, setRetryCount] = useState(0)
  const [selectedOfferIds, setSelectedOfferIds] = useState<string[]>([])

  useEffect(() => {
    const normalized = query.trim()
    if (normalized.length < 2) {
      window.setTimeout(() => {
        setOffers([])
        setProviderState({ 'eBay Canada': 'loading', 'Amazon.ca': 'loading', 'Worthly catalogue': 'loading' })
        setProviderErrors([])
        setLoading(false)
      }, 0)
      return
    }

    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setLoading(true)
      setProviderErrors([])
      setProviderState({ 'eBay Canada': 'loading', 'Amazon.ca': 'loading', 'Worthly catalogue': 'loading' })

      const ebayParams = new URLSearchParams({ q: normalized, limit: '20', offset: '0', sort: sort === 'price' ? 'price' : 'bestMatch' })
      const amazonParams = new URLSearchParams({ q: normalized, limit: '10', offset: '0', sort: sort === 'price' ? 'price' : 'bestMatch' })
      const catalogueParams = new URLSearchParams({ q: normalized, limit: '50', offset: '0', sort: sort === 'price' ? 'price' : sort === 'newest' ? 'newest' : 'bestMatch' })

      const requests = await Promise.allSettled([
        fetch(`${API_URL}/api/ebay/search?${ebayParams}`, { signal: controller.signal }).then(async response => {
          const data = await response.json().catch(() => null)
          if (!response.ok) throw new Error(data?.detail || 'eBay Canada search is unavailable.')
          return data
        }),
        fetch(`${API_URL}/api/amazon/search?${amazonParams}`, { signal: controller.signal }).then(async response => {
          const data = await response.json().catch(() => null)
          if (!response.ok) throw new Error(data?.detail || 'Amazon.ca search is unavailable.')
          return data
        }),
        fetch(`${API_URL}/api/marketplace/catalogue-search?${catalogueParams}`, { signal: controller.signal }).then(async response => {
          const data = await response.json().catch(() => null)
          if (!response.ok) throw new Error(data?.detail || 'Worthly retailer catalogue search is unavailable.')
          return data
        }),
      ])

      if (controller.signal.aborted) return

      const merged: MarketplaceOffer[] = []
      const errors: string[] = []
      const nextState: Record<string, ProviderState> = {}

      const ebay = requests[0]
      if (ebay.status === 'fulfilled') {
        nextState['eBay Canada'] = 'ready'
        for (const [index, item] of (ebay.value.items || []).entries()) {
          const amount = item.price === null || item.price === undefined ? null : Number(item.price)
          merged.push({
            id: `ebay:${item.item_id || index}`,
            retailer: 'eBay Canada',
            title: item.title || 'Untitled listing',
            price: amount !== null && Number.isFinite(amount) ? amount : null,
            currency: item.currency || 'CAD',
            imageUrl: item.image_url || null,
            url: item.item_url || null,
            condition: item.condition || null,
            seller: item.seller || null,
            shipping: item.shipping_cost === null || item.shipping_cost === undefined ? null : Number(item.shipping_cost),
            availability: item.item_location ? `Item location: ${item.item_location}` : null,
            placement: 'ebay_search',
          })
        }
      } else {
        nextState['eBay Canada'] = 'error'
        if (lastSuccessfulSearch.current.query === normalized) {
          merged.push(...lastSuccessfulSearch.current.offers.filter(offer => offer.placement === 'ebay_search'))
        }
        if (ebay.reason?.name !== 'AbortError') errors.push(`eBay Canada: ${ebay.reason instanceof Error ? ebay.reason.message : 'Search unavailable'}`)
      }

      const amazon = requests[1]
      if (amazon.status === 'fulfilled') {
        nextState['Amazon.ca'] = 'ready'
        for (const [index, item] of (amazon.value.items || []).entries()) {
          const amount = item.price === null || item.price === undefined ? null : Number(item.price)
          merged.push({
            id: `amazon:${item.asin || index}`,
            retailer: 'Amazon.ca',
            title: item.title || 'Untitled listing',
            price: amount !== null && Number.isFinite(amount) ? amount : null,
            currency: item.currency || 'CAD',
            imageUrl: item.image_url || null,
            url: item.item_url || null,
            condition: item.condition || null,
            seller: item.seller || null,
            shipping: null,
            availability: item.availability || (item.in_stock ? 'In stock' : 'Availability not confirmed'),
            placement: 'amazon_search',
          })
        }
      } else {
        nextState['Amazon.ca'] = 'error'
        if (lastSuccessfulSearch.current.query === normalized) {
          merged.push(...lastSuccessfulSearch.current.offers.filter(offer => offer.placement === 'amazon_search'))
        }
        if (amazon.reason?.name !== 'AbortError') errors.push(`Amazon.ca: ${amazon.reason instanceof Error ? amazon.reason.message : 'Search unavailable'}`)
      }

      const catalogue = requests[2]
      if (catalogue.status === 'fulfilled') {
        nextState['Worthly catalogue'] = 'ready'
        for (const [index, item] of (catalogue.value.items || []).entries()) {
          const amount = item.price === null || item.price === undefined ? null : Number(item.price)
          merged.push({
            id: `catalogue:${item.id || index}`,
            productId: item.product_id,
            retailer: item.retailer || 'Connected retailer',
            title: item.title || 'Untitled catalogue offer',
            price: amount !== null && Number.isFinite(amount) ? amount : null,
            currency: item.currency || 'CAD',
            imageUrl: item.image_url || null,
            url: item.item_url || null,
            condition: null,
            seller: null,
            shipping: null,
            availability: item.availability || 'Availability recorded in Worthly catalogue',
            placement: 'product_comparison',
            source: item.source || 'Worthly retailer catalogue',
            recordedAt: item.recorded_at || null,
            sourceUpdatedAt: item.source_updated_at || null,
          })
        }
      } else {
        nextState['Worthly catalogue'] = 'error'
        if (lastSuccessfulSearch.current.query === normalized) {
          merged.push(...lastSuccessfulSearch.current.offers.filter(offer => offer.placement === 'product_comparison'))
        }
        if (catalogue.reason?.name !== 'AbortError') errors.push(`Worthly catalogue: ${catalogue.reason instanceof Error ? catalogue.reason.message : 'Search unavailable'}`)
      }

      setOffers(merged)
      lastSuccessfulSearch.current = { query: normalized, offers: merged }
      setProviderState(nextState)
      setProviderErrors(errors)
      setLoading(false)
    }, 300)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, sort, retryCount])

  const selectedOffers = useMemo(
    () => selectedOfferIds.map(id => offers.find(offer => offer.id === id)).filter((offer): offer is MarketplaceOffer => Boolean(offer)),
    [offers, selectedOfferIds],
  )

  const visibleOffers = useMemo(() => {
    const filtered = retailer === 'all' ? offers : offers.filter(offer => offer.retailer === retailer)
    if (sort === 'price-asc' || sort === 'price-desc') return [...filtered].sort((a, b) => {
      if (a.currency !== b.currency) {
        if (a.currency === 'CAD') return -1
        if (b.currency === 'CAD') return 1
        return a.currency.localeCompare(b.currency)
      }
      if (a.price === null) return b.price === null ? 0 : 1
      if (b.price === null) return -1
      return sort === 'price-asc' ? a.price - b.price : b.price - a.price
    })
    if (sort === 'retailer') return [...filtered].sort((a, b) => a.retailer.localeCompare(b.retailer) || a.title.localeCompare(b.title))
    return filtered
  }, [offers, retailer, sort])

  useEffect(() => {
    if (retailer !== 'all' && offers.length > 0 && !offers.some(offer => offer.retailer === retailer)) {
      window.setTimeout(() => setRetailer('all'), 0)
    }
  }, [offers, retailer])

  if (query.trim().length < 2) return null

  const readyCount = Object.values(providerState).filter(value => value === 'ready').length
  const totalProviders = Object.keys(providerState).length

  return (
    <section id="marketplace-results" className="mx-auto max-w-7xl px-5 pb-8 pt-5 lg:px-8" aria-live="polite" aria-busy={loading}>
      <div className="rounded-2xl border border-border/80 bg-card p-5 shadow-sm sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-primary">Unified live marketplace</p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight">Marketplace results for “{query.trim()}”</h2>
            <p className="mt-2 text-sm text-muted-foreground">One combined list of live marketplace results and the latest available offers from retailer feeds.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge variant="secondary">{offers.length} offers</Badge>
            <Badge variant="outline">{readyCount}/{totalProviders} sources responding</Badge>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-3 border-y border-border/70 py-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="grid flex-1 gap-1.5 sm:max-w-xs">
            <label htmlFor="marketplace-retailer" className="text-xs font-medium text-muted-foreground">Retailer</label>
            <Select value={retailer} onValueChange={(value: string | null) => setRetailer(value || 'all')}>
              <SelectTrigger id="marketplace-retailer"><SelectValue placeholder="All retailers" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All retailers</SelectItem>
                {Array.from(new Set(offers.map(offer => offer.retailer))).sort().map(name => <SelectItem key={name} value={name}>{name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5 sm:w-56">
            <label htmlFor="marketplace-sort" className="text-xs font-medium text-muted-foreground">Sort combined results</label>
            <Select value={sort} onValueChange={(value: string | null) => setSort(value || 'bestMatch')}>
              <SelectTrigger id="marketplace-sort"><SelectValue placeholder="Best match" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="bestMatch">Best match</SelectItem>
                <SelectItem value="price-asc">Price: low to high</SelectItem>
                <SelectItem value="price-desc">Price: high to low</SelectItem>
                <SelectItem value="retailer">Retailer: A to Z</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {loading && offers.length === 0 && (
          <div className="mt-5 grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3" role="status" aria-label="Loading marketplace offers">
            <span className="sr-only">Searching connected retailers for offers…</span>
            {Array.from({ length: 3 }, (_, index) => (
              <div key={index} aria-hidden="true" className="animate-pulse overflow-hidden rounded-xl border border-border/80 bg-background">
                <div className="h-32 bg-muted/70 sm:h-44" />
                <div className="space-y-3 p-4">
                  <div className="h-5 w-24 rounded-full bg-muted" />
                  <div className="h-4 w-full rounded bg-muted" />
                  <div className="h-4 w-2/3 rounded bg-muted" />
                  <div className="mt-5 h-10 rounded-lg bg-muted" />
                </div>
              </div>
            ))}
          </div>
        )}
        {loading && offers.length > 0 && <p role="status" className="mt-4 text-sm text-muted-foreground">Updating offers from connected retailers…</p>}
        {providerErrors.length > 0 && (
          <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
            <p className="font-medium">Some retailers did not return results.</p>
            {providerErrors.map(error => <p key={error} className="mt-1 text-muted-foreground">{error}</p>)}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">Successful retailer results stay available. Retry to check unavailable sources again.</p>
              <Button size="sm" variant="outline" onClick={() => setRetryCount(count => count + 1)} disabled={loading}>Retry unavailable sources</Button>
            </div>
          </div>
        )}

        {!loading && offers.length === 0 && providerErrors.length === 0 && (
          <p className="mt-5 rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">No offers matched this search. Try a broader product name or a different search term.</p>
        )}

        {!loading && offers.length > 0 && visibleOffers.length === 0 && (
          <div className="mt-5 flex flex-col items-start gap-3 rounded-xl border border-dashed border-border p-6 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">No offers from {retailer} matched the current results.</p>
            <Button size="sm" variant="outline" onClick={() => setRetailer('all')}>Show all retailers</Button>
          </div>
        )}

        {visibleOffers.length > 0 && (
          <>
            <div className="mt-4 flex items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">Showing {visibleOffers.length} of {offers.length} offers · currencies stay separate; CAD appears first and is not converted.</p>
              <Button size="sm" variant="ghost" onClick={() => { setRetailer('all'); setSort('bestMatch') }} disabled={retailer === 'all' && sort === 'bestMatch'}>Reset filters</Button>
            </div>
            {selectedOffers.length > 0 && (
              <section aria-labelledby="offer-comparison-title" className="mt-5 rounded-xl border border-primary/30 bg-primary/5 p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 id="offer-comparison-title" className="text-base font-semibold">Compare selected offers</h3>
                    <p className="mt-1 text-xs text-muted-foreground">Compare up to three listings. Prices in different currencies are not converted.</p>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => setSelectedOfferIds([])}>Clear comparison</Button>
                </div>
                <div className="mt-4 grid gap-3 md:grid-cols-3">
                  {selectedOffers.map(offer => {
                    const shippingKnown = offer.shipping !== null && Number.isFinite(offer.shipping)
                    const itemPriceKnown = offer.price !== null && Number.isFinite(offer.price)
                    return (
                      <article key={offer.id} className="min-w-0 rounded-lg border border-border bg-background p-3">
                        <div className="flex items-start justify-between gap-2">
                          <Badge variant="secondary">{offer.retailer}</Badge>
                          <Button size="sm" variant="ghost" aria-label={`Remove ${offer.title} from comparison`} onClick={() => setSelectedOfferIds(ids => ids.filter(id => id !== offer.id))}>Remove</Button>
                        </div>
                        <h4 className="mt-2 line-clamp-2 text-sm font-semibold">{offer.title}</h4>
                        <dl className="mt-3 space-y-2 text-xs">
                          <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Item price</dt><dd className="text-right font-semibold">{money(offer.price, offer.currency)}</dd></div>
                          <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Shipping</dt><dd className="text-right">{shippingKnown ? money(offer.shipping, offer.currency) : 'Unknown / checkout'}</dd></div>
                          <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Currency</dt><dd>{offer.currency}</dd></div>
                          <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Condition</dt><dd className="text-right">{offer.condition || 'Not provided'}</dd></div>
                          <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Seller</dt><dd className="max-w-[60%] text-right">{offer.seller || 'Not provided'}</dd></div>
                          <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Availability</dt><dd className="max-w-[60%] text-right">{offer.availability || 'Not confirmed'}</dd></div>
                          <div className="border-t border-border pt-2">
                            <dt className="text-muted-foreground">Item + known shipping</dt>
                            <dd className="mt-1 text-right font-semibold">{itemPriceKnown && shippingKnown ? money(offer.price! + offer.shipping!, offer.currency) : 'Cannot calculate'}</dd>
                          </div>
                        </dl>
                        {!shippingKnown && <p className="mt-3 text-[11px] text-amber-700 dark:text-amber-300">Final delivered cost is unknown. Taxes and checkout fees may also apply.</p>}
                        {safeRetailerUrl(offer.url) && <a href={safeRetailerUrl(offer.url)!} target="_blank" rel="noopener noreferrer sponsored" className="mt-3 inline-flex text-xs font-semibold text-primary underline-offset-4 hover:underline">View listing ↗</a>}
                      </article>
                    )
                  })}
                </div>
                <p className="mt-4 text-xs text-muted-foreground">Selected listings may differ in model, condition, seller, or bundle contents. Verify each retailer listing. Item + shipping excludes unknown charges and is not a delivered-price guarantee.</p>
              </section>
            )}
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
              {visibleOffers.map(offer => (
                <article key={offer.id} className="group flex min-w-0 flex-col overflow-hidden rounded-xl border border-border/80 bg-background transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lg">
                  <OfferImage key={offer.imageUrl || offer.id} src={offer.imageUrl} title={offer.title} />
                  <div className="flex flex-1 flex-col p-3 sm:p-4">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <Badge variant="secondary">{offer.retailer}</Badge>
                      {offer.condition && <span className="truncate text-[11px] text-muted-foreground">{offer.condition}</span>}
                    </div>
                    <h3 className="line-clamp-2 min-h-10 text-sm font-semibold leading-5">{offer.title}</h3>
                    <p className="mt-3 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Item price</p>
                    <p className="text-xl font-bold tracking-tight">{money(offer.price, offer.currency)}</p>
                    {offer.shipping !== null ? <p className="mt-1 text-xs text-muted-foreground">Shipping estimate: {money(offer.shipping, offer.currency)}</p> : <p className="mt-1 text-xs text-muted-foreground">Shipping shown at retailer checkout</p>}
                    {offer.source && <div className="mt-1 space-y-1 text-[11px] text-muted-foreground">
                      <p>{offer.source}</p>
                      {(() => {
                        const freshness = verificationFreshness(offer.sourceUpdatedAt)
                        const toneClass = freshness.tone === 'fresh'
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : freshness.tone === 'recent'
                            ? 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                            : freshness.tone === 'stale'
                              ? 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                              : 'border-border bg-muted text-muted-foreground'
                        return <span className={`inline-flex rounded-full border px-2 py-0.5 font-medium ${toneClass}`}>{freshness.label}</span>
                      })()}
                      {offer.sourceUpdatedAt && <p>Retailer verified {new Date(offer.sourceUpdatedAt).toLocaleDateString('en-CA')}</p>}
                      {offer.recordedAt && <p>Price recorded {new Date(offer.recordedAt).toLocaleDateString('en-CA')}</p>}
                    </div>}
                    {(offer.seller || offer.availability) && <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">{[offer.seller ? `Seller: ${offer.seller}` : null, offer.availability].filter(Boolean).join(' · ')}</p>}
                    <Button size="sm" variant={selectedOfferIds.includes(offer.id) ? 'secondary' : 'outline'} aria-label={`${selectedOfferIds.includes(offer.id) ? 'Remove from comparison' : 'Add to comparison'}: ${offer.title}`} aria-pressed={selectedOfferIds.includes(offer.id)} disabled={!selectedOfferIds.includes(offer.id) && selectedOfferIds.length >= 3} onClick={() => setSelectedOfferIds(ids => ids.includes(offer.id) ? ids.filter(id => id !== offer.id) : [...ids, offer.id])} className="mt-3 min-h-10 w-full">{selectedOfferIds.includes(offer.id) ? 'Selected for comparison' : selectedOfferIds.length >= 3 ? 'Comparison full' : 'Compare offer'}</Button>
                    {safeRetailerUrl(offer.url) ? <a href={safeRetailerUrl(offer.url)!} target="_blank" rel="noopener noreferrer sponsored" onClick={() => trackAffiliateClick({ product_id: offer.productId, retailer: offer.retailer, placement: offer.placement })} className="mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-lg sm:w-auto sm:self-start bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">View at {offer.retailer} ↗</a> : <span className="mt-4 text-xs text-muted-foreground">Retailer link unavailable</span>}
                  </div>
                </article>
              ))}
            </div>
          </>
        )}

        <p className="mt-5 border-t border-border/70 pt-4 text-xs text-muted-foreground">Retailer prices and availability can change. Shipping and taxes are not consistently available across sources, so the lowest item price is not necessarily the lowest delivered price. Worthly may earn a commission from eligible purchases.</p>
      </div>
    </section>
  )
}
