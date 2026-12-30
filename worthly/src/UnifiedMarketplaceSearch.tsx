import { Skeleton } from './components/ui/skeleton'
import type { ApiProduct } from './api/products'
import ProductCard from './ProductCard'
import { Label } from './components/ui/label'
import { Input } from './components/ui/input'
import { useEffect, useMemo, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { apiUrl } from './api/client'
import { trackAffiliateClick } from './api/products'
import {
  formatMarketplaceDate,
  formatMarketplaceMoney,
  latestMarketplaceTimestamp,
  marketplaceKnownTotal,
  marketplaceHasKnownShipping,
  marketplaceRelevanceScore,
  marketplacePriceNeedsRecheck,
  parseMarketplaceAmount,
  safeRetailerUrl,
  verificationFreshness,
} from './lib/marketplace'
import { Badge } from './components/ui/badge'
import { Button } from './components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './components/ui/select'

type MarketplaceOffer = {
  id: string
  retailer: string
  productId?: number
  source?: string
  recordedAt?: string | null
  sourceUpdatedAt?: string | null
  listedAt?: string | null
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
    return (
      <div
        className="bg-muted/30 text-muted-foreground flex h-32 items-center justify-center px-4 text-center text-xs sm:h-44"
        role="img"
        aria-label={`Image unavailable for ${title}`}
      >
        Image unavailable
      </div>
    )
  }

  return (
    <img
      src={src}
      alt={`${title} product`}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="bg-muted/30 h-32 w-full object-contain p-3 sm:h-44 sm:p-5"
    />
  )
}

type UnifiedMarketplaceSearchProps = {
  query: string
  catalogueProducts: ApiProduct[]
  catalogueLoading: boolean
  catalogueError: string
  categories: string[]
  selectedCategory: string
  onCategoryChange: (value: string) => void
  productSort: string
  onProductSortChange: (value: string) => void
  hasMoreProducts: boolean
  loadingMoreProducts: boolean
  onLoadMoreProducts: () => void
  onRefreshProducts: () => void
  savedProductIds: number[]
  onToggleSaved: (productId: number) => void
  comparingProductIds: number[]
  onToggleCompare: (product: ApiProduct) => void
  onOpenProduct: (product: ApiProduct) => void
}

export default function UnifiedMarketplaceSearch({
  query,
  catalogueProducts,
  catalogueLoading,
  catalogueError,
  categories,
  selectedCategory,
  onCategoryChange,
  productSort,
  onProductSortChange,
  hasMoreProducts,
  loadingMoreProducts,
  onLoadMoreProducts,
  onRefreshProducts,
  savedProductIds,
  onToggleSaved,
  comparingProductIds,
  onToggleCompare,
  onOpenProduct,
}: UnifiedMarketplaceSearchProps) {
  const [offers, setOffers] = useState<MarketplaceOffer[]>([])
  const lastSuccessfulSearch = useRef<PreviousSearch>({ query: '', offers: [] })
  const [providerState, setProviderState] = useState<Record<string, ProviderState>>({
    'eBay Canada': 'loading',
    'Amazon.ca': 'loading',
    'Worthly stored offers': 'loading',
  })
  const [providerErrors, setProviderErrors] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [sort, setSort] = useState('bestMatch')
  const [retailer, setRetailer] = useState('all')
  const [condition, setCondition] = useState('all')
  const [currency, setCurrency] = useState('all')
  const [shippingFilter, setShippingFilter] = useState('all')
  const [minimumPrice, setMinimumPrice] = useState('')
  const [maximumPrice, setMaximumPrice] = useState('')
  const [retryCount, setRetryCount] = useState(0)
  const [selectedOfferIds, setSelectedOfferIds] = useState<string[]>([])
  const [previousQuery, setPreviousQuery] = useState(query)
  const invalidPriceRange =
    minimumPrice.trim() !== '' &&
    maximumPrice.trim() !== '' &&
    Number(minimumPrice) > Number(maximumPrice)

  if (previousQuery !== query) {
    setPreviousQuery(query)
    setOffers([])
    setProviderErrors([])
    setProviderState({
      'eBay Canada': 'loading',
      'Amazon.ca': 'loading',
      'Worthly stored offers': 'loading',
    })
    setLoading(true)
    setSelectedOfferIds([])
    setRetailer('all')
    setCondition('all')
    setCurrency('all')
    setMinimumPrice('')
    setMaximumPrice('')
  }

  useEffect(() => {
    const normalized = query.trim()
    const controller = new AbortController()
    if (normalized.length < 2) {
      const resetTimer = window.setTimeout(() => {
        setOffers([])
        setProviderState({
          'eBay Canada': 'loading',
          'Amazon.ca': 'loading',
          'Worthly stored offers': 'loading',
        })
        setProviderErrors([])
        setLoading(false)
      }, 0)
      return () => {
        window.clearTimeout(resetTimer)
        controller.abort()
      }
    }

    const timer = window.setTimeout(async () => {
      setLoading(true)
      setProviderErrors([])
      setProviderState({
        'eBay Canada': 'loading',
        'Amazon.ca': 'loading',
        'Worthly stored offers': 'loading',
      })

      const ebayParams = new URLSearchParams({
        q: normalized,
        limit: '20',
        offset: '0',
        sort: 'bestMatch',
      })
      const amazonParams = new URLSearchParams({
        q: normalized,
        limit: '10',
        offset: '0',
        sort: 'bestMatch',
      })
      const catalogueParams = new URLSearchParams({
        q: normalized,
        limit: '50',
        offset: '0',
        sort: 'bestMatch',
      })

      const requests = await Promise.allSettled([
        fetch(apiUrl(`/api/ebay/search?${ebayParams}`), { signal: controller.signal }).then(
          async (response) => {
            const data = await response.json().catch(() => null)
            if (!response.ok) throw new Error(data?.detail || 'eBay Canada search is unavailable.')
            return data
          },
        ),
        fetch(apiUrl(`/api/amazon/search?${amazonParams}`), { signal: controller.signal }).then(
          async (response) => {
            const data = await response.json().catch(() => null)
            if (!response.ok) throw new Error(data?.detail || 'Amazon.ca search is unavailable.')
            return data
          },
        ),
        fetch(apiUrl(`/api/marketplace/catalogue-search?${catalogueParams}`), {
          signal: controller.signal,
        }).then(async (response) => {
          const data = await response.json().catch(() => null)
          if (!response.ok)
            throw new Error(data?.detail || 'Worthly stored retailer offers are unavailable.')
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
          const amount = parseMarketplaceAmount(item.price)
          merged.push({
            id: `ebay:${item.item_id || index}`,
            retailer: 'eBay Canada',
            title: item.title || 'Untitled listing',
            price: amount,
            currency: item.currency || 'CAD',
            imageUrl: item.image_url || null,
            url: item.item_url || null,
            condition: item.condition || null,
            seller: item.seller || null,
            shipping: parseMarketplaceAmount(item.shipping_cost),
            availability: item.item_location ? `Item location: ${item.item_location}` : null,
            listedAt: item.item_creation_date || null,
            placement: 'ebay_search',
          })
        }
      } else {
        nextState['eBay Canada'] = 'error'
        if (lastSuccessfulSearch.current.query === normalized) {
          merged.push(
            ...lastSuccessfulSearch.current.offers.filter(
              (offer) => offer.placement === 'ebay_search',
            ),
          )
        }
        if (ebay.reason?.name !== 'AbortError')
          errors.push(
            `eBay Canada: ${ebay.reason instanceof Error ? ebay.reason.message : 'Search unavailable'}`,
          )
      }

      const amazon = requests[1]
      if (amazon.status === 'fulfilled') {
        nextState['Amazon.ca'] = 'ready'
        for (const [index, item] of (amazon.value.items || []).entries()) {
          const amount = parseMarketplaceAmount(item.price)
          merged.push({
            id: `amazon:${item.asin || index}`,
            retailer: 'Amazon.ca',
            title: item.title || 'Untitled listing',
            price: amount,
            currency: item.currency || 'CAD',
            imageUrl: item.image_url || null,
            url: item.item_url || null,
            condition: item.condition || null,
            seller: item.seller || null,
            shipping: null,
            availability:
              item.availability || (item.in_stock ? 'In stock' : 'Availability not confirmed'),
            placement: 'amazon_search',
          })
        }
      } else {
        nextState['Amazon.ca'] = 'error'
        if (lastSuccessfulSearch.current.query === normalized) {
          merged.push(
            ...lastSuccessfulSearch.current.offers.filter(
              (offer) => offer.placement === 'amazon_search',
            ),
          )
        }
        if (amazon.reason?.name !== 'AbortError')
          errors.push(
            `Amazon.ca: ${amazon.reason instanceof Error ? amazon.reason.message : 'Search unavailable'}`,
          )
      }

      const catalogue = requests[2]
      if (catalogue.status === 'fulfilled') {
        nextState['Worthly stored offers'] = 'ready'
        for (const [index, item] of (catalogue.value.items || []).entries()) {
          const amount = parseMarketplaceAmount(item.price)
          merged.push({
            id: `catalogue:${item.id || index}`,
            productId: item.product_id,
            retailer: item.retailer || 'Connected retailer',
            title: item.title || 'Untitled stored offer',
            price: amount,
            currency: item.currency || 'CAD',
            imageUrl: item.image_url || null,
            url: item.item_url || null,
            condition: null,
            seller: null,
            shipping: null,
            availability: item.availability || 'Availability recorded by Worthly',
            placement: 'product_comparison',
            source: item.source || 'Worthly stored retailer data',
            recordedAt: item.recorded_at || null,
            sourceUpdatedAt: item.source_updated_at || null,
          })
        }
      } else {
        nextState['Worthly stored offers'] = 'error'
        if (lastSuccessfulSearch.current.query === normalized) {
          merged.push(
            ...lastSuccessfulSearch.current.offers.filter(
              (offer) => offer.placement === 'product_comparison',
            ),
          )
        }
        if (catalogue.reason?.name !== 'AbortError')
          errors.push(
            `Worthly stored offers: ${catalogue.reason instanceof Error ? catalogue.reason.message : 'Search unavailable'}`,
          )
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
  }, [query, retryCount])

  const selectedOffers = useMemo(
    () =>
      selectedOfferIds
        .map((id) => offers.find((offer) => offer.id === id))
        .filter((offer): offer is MarketplaceOffer => Boolean(offer)),
    [offers, selectedOfferIds],
  )

  const availableConditions = useMemo(
    () =>
      Array.from(
        new Set(
          offers
            .map((offer) => offer.condition?.trim())
            .filter((value): value is string => Boolean(value)),
        ),
      ).sort((a, b) => a.localeCompare(b)),
    [offers],
  )
  const availableCurrencies = useMemo(
    () => Array.from(new Set(offers.map((offer) => offer.currency))).sort(),
    [offers],
  )

  const visibleOffers = useMemo(() => {
    const filtered = offers.filter(
      (offer) =>
        (retailer === 'all' || offer.retailer === retailer) &&
        (condition === 'all' || offer.condition?.trim() === condition) &&
        (currency === 'all' || offer.currency === currency) &&
        (shippingFilter === 'all' ||
          (shippingFilter === 'known'
            ? marketplaceHasKnownShipping(offer.shipping)
            : !marketplaceHasKnownShipping(offer.shipping))) &&
        (minimumPrice.trim() === '' ||
          (offer.price !== null && offer.price >= Number(minimumPrice))) &&
        (maximumPrice.trim() === '' ||
          (offer.price !== null && offer.price <= Number(maximumPrice))),
    )
    if (sort === 'bestMatch') {
      return [...filtered].sort(
        (a, b) => marketplaceRelevanceScore(b.title, query) - marketplaceRelevanceScore(a.title, query),
      )
    }
    if (sort === 'price-asc' || sort === 'price-desc')
      return [...filtered].sort((a, b) => {
        if (a.currency !== b.currency) {
          if (a.currency === 'CAD') return -1
          if (b.currency === 'CAD') return 1
          return a.currency.localeCompare(b.currency)
        }
        if (a.price === null) return b.price === null ? 0 : 1
        if (b.price === null) return -1
        return sort === 'price-asc' ? a.price - b.price : b.price - a.price
      })
    if (sort === 'total-asc')
      return [...filtered].sort((a, b) => {
        if (a.currency !== b.currency) {
          if (a.currency === 'CAD') return -1
          if (b.currency === 'CAD') return 1
          return a.currency.localeCompare(b.currency)
        }
        const aTotal = marketplaceKnownTotal(a.price, a.shipping)
        const bTotal = marketplaceKnownTotal(b.price, b.shipping)
        if (aTotal === null) return bTotal === null ? a.title.localeCompare(b.title) : 1
        if (bTotal === null) return -1
        return aTotal - bTotal || a.title.localeCompare(b.title)
      })
    if (sort === 'newest')
      return [...filtered].sort((a, b) => {
        const aDate = latestMarketplaceTimestamp(a.sourceUpdatedAt, a.recordedAt, a.listedAt)
        const bDate = latestMarketplaceTimestamp(b.sourceUpdatedAt, b.recordedAt, b.listedAt)
        if (aDate === null) return bDate === null ? a.title.localeCompare(b.title) : 1
        if (bDate === null) return -1
        return bDate - aDate || a.title.localeCompare(b.title)
      })
    if (sort === 'retailer')
      return [...filtered].sort(
        (a, b) => a.retailer.localeCompare(b.retailer) || a.title.localeCompare(b.title),
      )
    return filtered
  }, [offers, retailer, condition, currency, shippingFilter, minimumPrice, maximumPrice, sort, query])

  useEffect(() => {
    if (offers.length === 0) return

    const retailerIsAvailable =
      retailer === 'all' || offers.some((offer) => offer.retailer === retailer)
    const conditionIsAvailable =
      condition === 'all' || offers.some((offer) => offer.condition?.trim() === condition)
    const currencyIsAvailable =
      currency === 'all' || offers.some((offer) => offer.currency === currency)

    if (retailerIsAvailable && conditionIsAvailable && currencyIsAvailable) return

    const resetTimer = window.setTimeout(() => {
      if (!retailerIsAvailable) setRetailer('all')
      if (!conditionIsAvailable) setCondition('all')
      if (!currencyIsAvailable) setCurrency('all')
    }, 0)

    return () => window.clearTimeout(resetTimer)
  }, [offers, retailer, condition, currency])

  if (
    query.trim().length < 2 &&
    catalogueProducts.length === 0 &&
    !catalogueLoading &&
    !catalogueError
  ) {
    return null
  }

  const readyCount = Object.values(providerState).filter((value) => value === 'ready').length
  const totalProviders = Object.keys(providerState).length

  function refreshMarketplace() {
    onRefreshProducts()
    if (query.trim().length >= 2) setRetryCount((count) => count + 1)
  }

  return (
    <section
      id="marketplace-results"
      className="mx-auto max-w-7xl px-5 pt-5 pb-8 lg:px-8"
      aria-live="polite"
      aria-busy={loading || catalogueLoading}
    >
      <div className="border-border/80 bg-card rounded-2xl border p-5 shadow-sm sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-primary text-xs font-semibold tracking-widest uppercase">
              Unified search
            </p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight">
              {query.trim().length >= 2
                ? `Search results for “${query.trim()}”`
                : 'Explore products and offers'}
            </h2>
            <p className="text-muted-foreground mt-2 text-sm">
              Search once to discover products and compare available retailer listings in one
              place.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">
              {catalogueProducts.length} {catalogueProducts.length === 1 ? 'product' : 'products'}
            </Badge>
            {offers.length > 0 && (
              <Badge variant="outline">
                {offers.length} retailer {offers.length === 1 ? 'listing' : 'listings'}
              </Badge>
            )}
            {query.trim().length >= 2 && (
              <Badge variant="outline">
                {readyCount}/{totalProviders} sources responding
              </Badge>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={refreshMarketplace}
              disabled={catalogueLoading}
            >
              <RefreshCw size={14} className={catalogueLoading ? 'animate-spin' : ''} />
              Refresh
            </Button>
          </div>
        </div>

        <div className="border-border/70 mt-5 grid grid-cols-1 gap-3 border-b py-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label
              htmlFor="marketplace-category"
              className="text-muted-foreground text-xs font-medium"
            >
              Category
            </Label>
            <Select
              value={selectedCategory}
              onValueChange={(value: string | null) => onCategoryChange(value || 'All')}
            >
              <SelectTrigger id="marketplace-category">
                <SelectValue placeholder="All categories" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="All">All categories</SelectItem>
                {categories.map((category) => (
                  <SelectItem key={category} value={category}>
                    {category}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label
              htmlFor="marketplace-product-sort"
              className="text-muted-foreground text-xs font-medium"
            >
              Sort products
            </Label>
            <Select
              value={productSort}
              onValueChange={(value: string | null) => {
                if (value) onProductSortChange(value)
              }}
            >
              <SelectTrigger id="marketplace-product-sort">
                <SelectValue placeholder="Alphabetical (A–Z)" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="name">Alphabetical (A–Z)</SelectItem>
                <SelectItem value="category">Category</SelectItem>
                <SelectItem value="newest">Newest first</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <div
          className={
            query.trim().length >= 2
              ? 'border-border/70 mt-5 grid grid-cols-1 gap-3 border-y py-4 sm:grid-cols-2 xl:grid-cols-7'
              : 'hidden'
          }
        >
          <div className="grid gap-1.5">
            <Label
              htmlFor="marketplace-retailer"
              className="text-muted-foreground text-xs font-medium"
            >
              Retailer listings
            </Label>
            <Select
              value={retailer}
              onValueChange={(value: string | null) => setRetailer(value || 'all')}
            >
              <SelectTrigger id="marketplace-retailer">
                <SelectValue placeholder="All retailers" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All retailers</SelectItem>
                {Array.from(new Set(offers.map((offer) => offer.retailer)))
                  .sort()
                  .map((name) => (
                    <SelectItem key={name} value={name}>
                      {name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label
              htmlFor="marketplace-condition"
              className="text-muted-foreground text-xs font-medium"
            >
              Condition
            </Label>
            <Select
              value={condition}
              onValueChange={(value: string | null) => setCondition(value || 'all')}
            >
              <SelectTrigger id="marketplace-condition">
                <SelectValue placeholder="All conditions" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All conditions</SelectItem>
                {availableConditions.map((value) => (
                  <SelectItem key={value} value={value}>
                    {value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label
              htmlFor="marketplace-currency"
              className="text-muted-foreground text-xs font-medium"
            >
              Currency
            </Label>
            <Select
              value={currency}
              onValueChange={(value: string | null) => setCurrency(value || 'all')}
            >
              <SelectTrigger id="marketplace-currency">
                <SelectValue placeholder="All currencies" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All currencies</SelectItem>
                {availableCurrencies.map((value) => (
                  <SelectItem key={value} value={value}>
                    {value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label
              htmlFor="marketplace-shipping"
              className="text-muted-foreground text-xs font-medium"
            >
              Shipping information
            </Label>
            <Select
              value={shippingFilter}
              onValueChange={(value: string | null) => setShippingFilter(value || 'all')}
            >
              <SelectTrigger id="marketplace-shipping">
                <SelectValue placeholder="Any shipping status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Any shipping status</SelectItem>
                <SelectItem value="known">Shipping amount provided</SelectItem>
                <SelectItem value="unknown">Shipping amount unknown</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-1.5">
            <Label
              htmlFor="marketplace-min-price"
              className="text-muted-foreground text-xs font-medium"
            >
              Minimum price
            </Label>
            <Input
              id="marketplace-min-price"
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              placeholder="No minimum"
              value={minimumPrice}
              onChange={(event) => setMinimumPrice(event.target.value)}
              aria-label="Minimum offer price"
              aria-invalid={invalidPriceRange}
            />
          </div>
          <div className="grid gap-1.5">
            <Label
              htmlFor="marketplace-max-price"
              className="text-muted-foreground text-xs font-medium"
            >
              Maximum price
            </Label>
            <Input
              id="marketplace-max-price"
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              placeholder="No maximum"
              value={maximumPrice}
              onChange={(event) => setMaximumPrice(event.target.value)}
              aria-label="Maximum offer price"
              aria-invalid={invalidPriceRange}
            />
          </div>
          <div className="grid gap-1.5">
            <Label
              htmlFor="marketplace-sort"
              className="text-muted-foreground text-xs font-medium"
            >
              Sort retailer offers
            </Label>
            <Select
              value={sort}
              onValueChange={(value: string | null) => setSort(value || 'bestMatch')}
            >
              <SelectTrigger id="marketplace-sort">
                <SelectValue placeholder="Best match" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="bestMatch">Best match</SelectItem>
                <SelectItem value="price-asc">Price: low to high</SelectItem>
                <SelectItem value="price-desc">Price: high to low</SelectItem>
                <SelectItem value="total-asc">Lowest item + known shipping</SelectItem>
                <SelectItem value="newest">Recently listed / verified / recorded</SelectItem>
                <SelectItem value="retailer">Retailer: A to Z</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <p
          className={
            query.trim().length >= 2
              ? 'text-muted-foreground mt-2 text-xs'
              : 'hidden'
          }
        >
          Price limits use each listing’s displayed currency. Select a currency to compare offers
          on the same basis.
        </p>
        {query.trim().length >= 2 && invalidPriceRange && (
          <p className="mt-2 text-sm text-destructive" role="alert">
            Minimum price must be less than or equal to maximum price.
          </p>
        )}

        {catalogueError && (
          <p role="status" className="text-muted-foreground mt-4 text-sm">
            Worthly products could not be loaded: {catalogueError}
          </p>
        )}

        {!catalogueLoading && catalogueProducts.length === 0 && query.trim().length >= 2 && (
          <p className="text-muted-foreground mt-4 rounded-xl border border-dashed p-5 text-sm">
            No matching Worthly products were found. Available retailer listings are shown below.
          </p>
        )}

        {(catalogueProducts.length > 0 || catalogueLoading) && (
          <section aria-labelledby="worthly-product-results" className="mt-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3
                  id="worthly-product-results"
                  className="text-base font-semibold"
                >
                  Products
                </h3>
                <p className="text-muted-foreground mt-1 text-xs">
                  Product details and retailer listings, brought together in one marketplace.
                </p>
              </div>
              <Badge variant="outline">
                {catalogueProducts.length} {catalogueProducts.length === 1 ? 'product' : 'products'}
              </Badge>
            </div>
            {catalogueLoading && catalogueProducts.length === 0 && (
              <p role="status" className="text-muted-foreground py-4 text-sm">
                Loading products…
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {catalogueProducts.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  saved={savedProductIds.includes(product.id)}
                  onToggleSaved={() => onToggleSaved(product.id)}
                  comparing={comparingProductIds.includes(product.id)}
                  onToggleCompare={() => onToggleCompare(product)}
                  onView={() => onOpenProduct(product)}
                />
              ))}
            </div>
            {hasMoreProducts && (
              <div className="mt-6 flex justify-center">
                <Button
                  type="button"
                  variant="outline"
                  onClick={onLoadMoreProducts}
                  disabled={loadingMoreProducts || catalogueLoading}
                >
                  {loadingMoreProducts ? 'Loading more…' : 'Load more products'}
                </Button>
              </div>
            )}
          </section>
        )}

        <div className={catalogueProducts.length > 0 ? 'mt-7 border-t pt-5' : 'mt-5'}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold">Retailer listings</h3>
              <p className="text-muted-foreground mt-1 text-xs">
                Live marketplace results and the latest available recorded prices.
              </p>
            </div>
            <Badge variant="outline">{offers.length} listings</Badge>
          </div>
        </div>

        {query.trim().length < 2 && (
          <p className="text-muted-foreground mt-4 text-sm">Enter a product name above to check live retailer listings alongside these products.</p>
        )}
        {loading && offers.length === 0 && (
          <div
            className="mt-5 grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3"
            role="status"
            aria-label="Loading marketplace offers"
          >
            <span className="sr-only">Searching connected retailers for offers…</span>
            {Array.from({ length: 3 }, (_, index) => (
              <div
                key={index}
                aria-hidden="true"
                className="border-border/80 bg-background animate-pulse overflow-hidden rounded-xl border"
              >
                <Skeleton className="h-32 rounded-none sm:h-44" />
                <div className="space-y-3 p-4">
                  <Skeleton className="h-5 w-24 rounded-full" />
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="mt-5 h-10 rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        )}
        {loading && offers.length > 0 && (
          <p role="status" className="text-muted-foreground mt-4 text-sm">
            Updating offers from connected retailers…
          </p>
        )}
        {providerErrors.length > 0 && (
          <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
            <p className="font-medium">Some retailers did not return results.</p>
            {providerErrors.map((error) => (
              <p key={error} className="text-muted-foreground mt-1">
                {error}
              </p>
            ))}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-muted-foreground text-xs">
                Successful retailer results stay available. Retry to check unavailable sources
                again.
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setRetryCount((count) => count + 1)}
                disabled={loading}
              >
                Retry unavailable sources
              </Button>
            </div>
          </div>
        )}

        {!loading &&
          offers.length === 0 &&
          catalogueProducts.length === 0 &&
          !catalogueLoading &&
          providerErrors.length === 0 && (
            <p className="border-border text-muted-foreground mt-5 rounded-xl border border-dashed p-6 text-sm">
              No products or offers matched this search. Try a broader product name or a different
              search term.
            </p>
          )}

        {!loading && offers.length > 0 && visibleOffers.length === 0 && (
          <div className="border-border mt-5 flex flex-col items-start gap-3 rounded-xl border border-dashed p-6 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-muted-foreground text-sm">No offers match the selected filters.</p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setRetailer('all')
                setCondition('all')
                setCurrency('all')
                setShippingFilter('all')
                setMinimumPrice('')
                setMaximumPrice('')
              }}
            >
              Clear filters
            </Button>
          </div>
        )}

        {visibleOffers.length > 0 && (
          <>
            <div className="mt-4 flex items-center justify-between gap-3">
              <p className="text-muted-foreground text-xs">
                Showing {visibleOffers.length} of {offers.length} offers · currencies stay separate;
                CAD appears first and is not converted.
              </p>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setRetailer('all')
                  setCondition('all')
                  setCurrency('all')
                  setShippingFilter('all')
                  setMinimumPrice('')
                  setMaximumPrice('')
                  setSort('bestMatch')
                }}
                disabled={
                  retailer === 'all' &&
                  condition === 'all' &&
                  currency === 'all' &&
                  shippingFilter === 'all' &&
                  minimumPrice === '' &&
                  maximumPrice === '' &&
                  sort === 'bestMatch'
                }
              >
                Reset filters
              </Button>
            </div>
            {selectedOffers.length > 0 && (
              <section
                aria-labelledby="offer-comparison-title"
                className="border-primary/30 bg-primary/5 mt-5 rounded-xl border p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 id="offer-comparison-title" className="text-base font-semibold">
                      Compare selected offers
                    </h3>
                    <p className="text-muted-foreground mt-1 text-xs">
                      Compare up to three listings. Prices in different currencies are not
                      converted.
                    </p>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => setSelectedOfferIds([])}>
                    Clear comparison
                  </Button>
                </div>
                <div className="mt-4 grid gap-3 md:grid-cols-3">
                  {selectedOffers.map((offer) => {
                    const shippingKnown = offer.shipping !== null && Number.isFinite(offer.shipping)
                    const itemPriceKnown = offer.price !== null && Number.isFinite(offer.price)
                    return (
                      <article
                        key={offer.id}
                        className="border-border bg-background min-w-0 rounded-lg border p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <Badge variant="secondary">{offer.retailer}</Badge>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Remove ${offer.title} from comparison`}
                            onClick={() =>
                              setSelectedOfferIds((ids) => ids.filter((id) => id !== offer.id))
                            }
                          >
                            Remove
                          </Button>
                        </div>
                        <h4 className="mt-2 line-clamp-2 text-sm font-semibold">{offer.title}</h4>
                        <dl className="mt-3 space-y-2 text-xs">
                          <div className="flex justify-between gap-3">
                            <dt className="text-muted-foreground">Item price</dt>
                            <dd className="text-right font-semibold">
                              {formatMarketplaceMoney(offer.price, offer.currency)}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-3">
                            <dt className="text-muted-foreground">Shipping</dt>
                            <dd className="text-right">
                              {shippingKnown
                                ? formatMarketplaceMoney(offer.shipping, offer.currency)
                                : 'Unknown / checkout'}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-3">
                            <dt className="text-muted-foreground">Currency</dt>
                            <dd>{offer.currency}</dd>
                          </div>
                          <div className="flex justify-between gap-3">
                            <dt className="text-muted-foreground">Condition</dt>
                            <dd className="text-right">{offer.condition || 'Not provided'}</dd>
                          </div>
                          <div className="flex justify-between gap-3">
                            <dt className="text-muted-foreground">Seller</dt>
                            <dd className="max-w-[60%] text-right">
                              {offer.seller || 'Not provided'}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-3">
                            <dt className="text-muted-foreground">Availability</dt>
                            <dd className="max-w-[60%] text-right">
                              {offer.availability || 'Not confirmed'}
                            </dd>
                          </div>
                          <div className="border-border border-t pt-2">
                            <dt className="text-muted-foreground">Item + known shipping</dt>
                            <dd className="mt-1 text-right font-semibold">
                              {itemPriceKnown && shippingKnown
                                ? formatMarketplaceMoney(
                                    offer.price! + offer.shipping!,
                                    offer.currency,
                                  )
                                : 'Cannot calculate'}
                            </dd>
                          </div>
                        </dl>
                        {!shippingKnown && (
                          <p className="mt-3 text-[11px] text-amber-700 dark:text-amber-300">
                            Final delivered cost is unknown. Taxes and checkout fees may also apply.
                          </p>
                        )}
                        {safeRetailerUrl(offer.url) && (
                          <a
                            href={safeRetailerUrl(offer.url)!}
                            target="_blank"
                            rel="noopener noreferrer sponsored"
                            className="text-primary mt-3 inline-flex text-xs font-semibold underline-offset-4 hover:underline"
                          >
                            View listing ↗
                          </a>
                        )}
                      </article>
                    )
                  })}
                </div>
                <p className="text-muted-foreground mt-4 text-xs">
                  Selected listings may differ in model, condition, seller, or bundle contents.
                  Verify each retailer listing. Item + shipping excludes unknown charges and is not
                  a delivered-price guarantee.
                </p>
              </section>
            )}
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
              {visibleOffers.map((offer) => (
                <article
                  key={offer.id}
                  className="group border-border/80 bg-background hover:border-primary/40 flex min-w-0 flex-col overflow-hidden rounded-xl border transition-all hover:-translate-y-0.5 hover:shadow-lg"
                >
                  <OfferImage
                    key={offer.imageUrl || offer.id}
                    src={offer.imageUrl}
                    title={offer.title}
                  />
                  <div className="flex flex-1 flex-col p-3 sm:p-4">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <Badge variant="secondary">{offer.retailer}</Badge>
                      {offer.condition && (
                        <span className="text-muted-foreground truncate text-[11px]">
                          {offer.condition}
                        </span>
                      )}
                    </div>
                    <h3 className="line-clamp-2 min-h-10 text-sm leading-5 font-semibold">
                      {offer.title}
                    </h3>
                    <p className="text-muted-foreground mt-3 text-[11px] font-medium tracking-wide uppercase">
                      {offer.source && marketplacePriceNeedsRecheck(offer.sourceUpdatedAt)
                        ? 'Last recorded price'
                        : 'Item price'}
                    </p>
                    {offer.source && marketplacePriceNeedsRecheck(offer.sourceUpdatedAt) && (
                      <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                        Price may have changed. Check the retailer listing before buying.
                      </p>
                    )}
                    <p className="text-xl font-bold tracking-tight">
                      {formatMarketplaceMoney(offer.price, offer.currency)}
                    </p>
                    {offer.shipping !== null ? (
                      <p className="text-muted-foreground mt-1 text-xs">
                        Shipping estimate: {formatMarketplaceMoney(offer.shipping, offer.currency)}
                      </p>
                    ) : (
                      <p className="text-muted-foreground mt-1 text-xs">
                        Shipping shown at retailer checkout
                      </p>
                    )}
                    {offer.listedAt && (
                      <p className="text-muted-foreground mt-1 text-xs">
                        Listed {formatMarketplaceDate(offer.listedAt) || 'Date unavailable'}
                      </p>
                    )}
                    {offer.source && (
                      <div className="text-muted-foreground mt-1 space-y-1 text-[11px]">
                        <p>{offer.source}</p>
                        {(() => {
                          const freshness = verificationFreshness(offer.sourceUpdatedAt)
                          const toneClass =
                            freshness.tone === 'fresh'
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                              : freshness.tone === 'recent'
                                ? 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300'
                                : freshness.tone === 'stale'
                                  ? 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                                  : 'border-border bg-muted text-muted-foreground'
                          return (
                            <span
                              className={`inline-flex rounded-full border px-2 py-0.5 font-medium ${toneClass}`}
                            >
                              {freshness.label}
                            </span>
                          )
                        })()}
                        {offer.sourceUpdatedAt && (
                          <p>
                            Retailer verified{' '}
                            {formatMarketplaceDate(offer.sourceUpdatedAt) || 'Date unavailable'}
                          </p>
                        )}
                        {offer.recordedAt && (
                          <p>
                            Price recorded{' '}
                            {formatMarketplaceDate(offer.recordedAt) || 'Date unavailable'}
                          </p>
                        )}
                      </div>
                    )}
                    {(offer.seller || offer.availability) && (
                      <p className="text-muted-foreground mt-2 line-clamp-2 text-xs">
                        {[offer.seller ? `Seller: ${offer.seller}` : null, offer.availability]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                    <Button
                      size="sm"
                      variant={selectedOfferIds.includes(offer.id) ? 'secondary' : 'outline'}
                      aria-label={`${selectedOfferIds.includes(offer.id) ? 'Remove from comparison' : 'Add to comparison'}: ${offer.title}`}
                      aria-pressed={selectedOfferIds.includes(offer.id)}
                      disabled={
                        !selectedOfferIds.includes(offer.id) && selectedOfferIds.length >= 3
                      }
                      onClick={() =>
                        setSelectedOfferIds((ids) =>
                          ids.includes(offer.id)
                            ? ids.filter((id) => id !== offer.id)
                            : [...ids, offer.id],
                        )
                      }
                      className="mt-3 min-h-10 w-full"
                    >
                      {selectedOfferIds.includes(offer.id)
                        ? 'Selected for comparison'
                        : selectedOfferIds.length >= 3
                          ? 'Comparison full'
                          : 'Compare offer'}
                    </Button>
                    {safeRetailerUrl(offer.url) ? (
                      <a
                        href={safeRetailerUrl(offer.url)!}
                        target="_blank"
                        rel="noopener noreferrer sponsored"
                        onClick={() =>
                          trackAffiliateClick({
                            ...(offer.productId !== undefined
                              ? { product_id: offer.productId }
                              : {}),
                            retailer: offer.retailer,
                            placement: offer.placement,
                          })
                        }
                        className="bg-primary text-primary-foreground focus-visible:outline-ring mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-lg px-4 py-2 text-xs font-semibold transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 sm:w-auto sm:self-start"
                      >
                        View at {offer.retailer} ↗
                      </a>
                    ) : (
                      <span className="text-muted-foreground mt-4 text-xs">
                        Retailer link unavailable
                      </span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </>
        )}

        <p className="border-border/70 text-muted-foreground mt-5 border-t pt-4 text-xs">
          Retailer prices and availability can change. Shipping and taxes are not consistently
          available across sources, so the lowest item price is not necessarily the lowest delivered
          price. Worthly may earn a commission from eligible purchases.
        </p>
      </div>
    </section>
  )
}
