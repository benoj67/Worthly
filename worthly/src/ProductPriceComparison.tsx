import { Skeleton } from './components/ui/skeleton'
import { Alert, AlertDescription } from './components/ui/alert'
import { Label } from './components/ui/label'
import { useEffect, useMemo, useState } from 'react'
import { getProductPrices, type ProductPrice } from './api/prices'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card'
import { Badge } from './components/ui/badge'
import { Button } from './components/ui/button'
import { Checkbox } from './components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './components/ui/select'
import { trackAffiliateClick } from './api/products'
import {
  formatProductPrice,
  getPriceRecordAgeInDays,
  getPriceRecordTimestamp,
} from './lib/priceFormatting'
import { ArrowUpRight, Clock3, FilterX, Truck } from 'lucide-react'

type Props = { productId: number }
type SortMode = 'lowest' | 'highest' | 'newest'

function getFreshness(recordedAt: string) {
  const ageInDays = getPriceRecordAgeInDays(recordedAt)
  if (ageInDays === null)
    return { label: 'Date unavailable', className: 'border-border text-muted-foreground' }
  if (ageInDays <= 7)
    return {
      label: ageInDays === 0 ? 'Recorded today' : `Recorded ${ageInDays}d ago`,
      className: 'border-emerald-500/35 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300',
    }
  if (ageInDays <= 30)
    return {
      label: `Recorded ${ageInDays}d ago`,
      className: 'border-amber-500/40 bg-amber-500/5 text-amber-700 dark:text-amber-300',
    }
  return {
    label: 'Older price record',
    className: 'border-destructive/35 bg-destructive/5 text-destructive',
  }
}

function ProductPriceComparison({ productId }: Props) {
  const [prices, setPrices] = useState<ProductPrice[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retailerFilter, setRetailerFilter] = useState('all')
  const [sortMode, setSortMode] = useState<SortMode>('lowest')
  const [hideOlderPrices, setHideOlderPrices] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function loadPrices() {
      try {
        setLoading(true)
        setError('')
        const data = await getProductPrices(productId)
        if (!cancelled) setPrices(data)
      } catch (err) {
        if (!cancelled)
          setError(err instanceof Error ? err.message : 'Unable to load retailer prices')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void loadPrices()
    return () => {
      cancelled = true
    }
  }, [productId])

  const retailers = useMemo(
    () =>
      Array.from(
        new Map(prices.map((item) => [item.retailer_id, item.retailer_name])).entries(),
      ).sort((a, b) => a[1].localeCompare(b[1])),
    [prices],
  )

  const visiblePrices = useMemo(
    () =>
      prices
        .filter((item) => retailerFilter === 'all' || String(item.retailer_id) === retailerFilter)
        .filter(
          (item) =>
            !hideOlderPrices ||
            (() => {
              const ageInDays = getPriceRecordAgeInDays(item.recorded_at)
              return ageInDays !== null && ageInDays <= 30
            })(),
        )
        .sort((a, b) => {
          if (a.currency !== b.currency) return a.currency.localeCompare(b.currency)
          if (sortMode === 'newest') {
            const aTimestamp = getPriceRecordTimestamp(a.recorded_at)
            const bTimestamp = getPriceRecordTimestamp(b.recorded_at)
            if (aTimestamp === null && bTimestamp === null)
              return a.retailer_name.localeCompare(b.retailer_name)
            if (aTimestamp === null) return 1
            if (bTimestamp === null) return -1
            return bTimestamp - aTimestamp
          }
          if (sortMode === 'highest')
            return b.price - a.price || a.retailer_name.localeCompare(b.retailer_name)
          return a.price - b.price || a.retailer_name.localeCompare(b.retailer_name)
        }),
    [prices, retailerFilter, hideOlderPrices, sortMode],
  )

  const currencyGroups = useMemo(() => {
    const groups = new Map<string, ProductPrice[]>()
    for (const item of visiblePrices) {
      const offers = groups.get(item.currency) || []
      offers.push(item)
      groups.set(item.currency, offers)
    }
    return Array.from(groups.entries()).map(([currency, offers]) => ({
      currency,
      offers:
        sortMode === 'newest'
          ? offers
          : [...offers].sort((a, b) =>
              sortMode === 'highest'
                ? b.price - a.price || a.retailer_name.localeCompare(b.retailer_name)
                : a.price - b.price || a.retailer_name.localeCompare(b.retailer_name),
            ),
    }))
  }, [visiblePrices, sortMode])

  const activeFilters =
    Number(retailerFilter !== 'all') + Number(hideOlderPrices) + Number(sortMode !== 'lowest')
  const clearFilters = () => {
    setRetailerFilter('all')
    setSortMode('lowest')
    setHideOlderPrices(false)
  }

  return (
    <Card className="h-full border-0 shadow-none ring-0">
      <CardHeader className="px-0 pt-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>Compare retailers</CardTitle>
            <CardDescription className="mt-1 max-w-xl">
              Compare available offers across retailers. Prices stay grouped by currency, with
              shipping shown separately.
            </CardDescription>
          </div>
          {!loading && !error && (
            <div className="flex flex-wrap gap-1.5">
              <Badge variant="secondary">
                {visiblePrices.length} {visiblePrices.length === 1 ? 'offer' : 'offers'}
              </Badge>
              <Badge variant="outline">
                {new Set(visiblePrices.map((item) => item.retailer_id)).size}{' '}
                {new Set(visiblePrices.map((item) => item.retailer_id)).size === 1
                  ? 'retailer'
                  : 'retailers'}
              </Badge>
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4 px-0 pb-0">
        {!loading && !error && prices.length > 0 && (
          <div className="border-border bg-muted/20 rounded-xl border p-3.5 sm:p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <FilterX size={15} className="text-primary" /> Refine comparison
              </div>
              {activeFilters > 0 && (
                <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
                  Clear all
                </Button>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label
                  className="text-muted-foreground text-xs font-medium"
                  htmlFor="comparison-retailer"
                >
                  Retailer
                </Label>
                <Select
                  value={retailerFilter}
                  onValueChange={(value: string | null) => setRetailerFilter(value ?? 'all')}
                >
                  <SelectTrigger id="comparison-retailer" className="h-10 w-full">
                    <SelectValue placeholder="All retailers" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All retailers</SelectItem>
                    {retailers.map(([id, name]) => (
                      <SelectItem key={id} value={String(id)}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label
                  className="text-muted-foreground text-xs font-medium"
                  htmlFor="comparison-sort"
                >
                  Sort offers
                </Label>
                <Select
                  value={sortMode}
                  onValueChange={(value: string | null) =>
                    setSortMode((value as SortMode) || 'lowest')
                  }
                >
                  <SelectTrigger id="comparison-sort" className="h-10 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="lowest">Lowest item price first</SelectItem>
                    <SelectItem value="highest">Highest item price first</SelectItem>
                    <SelectItem value="newest">Most recently recorded</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <Label className="text-muted-foreground mt-3 flex min-h-9 cursor-pointer items-center gap-2 text-sm">
              <Checkbox
                checked={hideOlderPrices}
                onCheckedChange={(checked) => setHideOlderPrices(checked === true)}
                aria-label="Hide price records older than 30 days"
              />
              Hide price records older than 30 days
            </Label>
          </div>
        )}

        {loading && (
          <div className="space-y-3" aria-label="Loading retailer offers" aria-busy="true">
            <Skeleton className="h-20 rounded-xl" />
            <Skeleton className="h-20 rounded-xl" />
          </div>
        )}
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {!loading && !error && prices.length === 0 && (
          <p className="border-border text-muted-foreground rounded-lg border border-dashed p-4 text-sm">
            No retailer prices are available yet. Offers from additional retailers will appear here
            as Worthly adds their listings to the catalogue.
          </p>
        )}
        {!loading && !error && prices.length > 0 && visiblePrices.length === 0 && (
          <div className="border-border rounded-lg border border-dashed p-5 text-center">
            <p className="text-sm font-medium">No offers match these filters</p>
            <p className="text-muted-foreground mt-1 text-xs">
              Try another retailer or show older price records.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={clearFilters}
            >
              Reset comparison
            </Button>
          </div>
        )}

        {!loading &&
          !error &&
          currencyGroups.map(({ currency, offers }) => {
            const lowestPrice = Math.min(...offers.map((offer) => offer.price))
            return (
              <section
                key={currency}
                aria-label={`${currency} retailer offers`}
                className="space-y-2.5"
              >
                {currencyGroups.length > 1 && (
                  <div className="border-border/70 flex items-center justify-between border-b pb-2">
                    <h3 className="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
                      {currency} offers
                    </h3>
                    <span className="text-muted-foreground text-xs">
                      {offers.length} {offers.length === 1 ? 'offer' : 'offers'}
                    </span>
                  </div>
                )}
                {offers.map((item) => {
                  const ageInDays = getAgeInDays(item.recorded_at)
                  const freshness = getFreshness(item.recorded_at)
                  const recordedTimestamp = getPriceRecordTimestamp(item.recorded_at)
                  const recordedLabel =
                    recordedTimestamp === null
                      ? 'Date unavailable'
                      : new Date(recordedTimestamp).toLocaleDateString('en-CA', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                      })
                  const isLowest = item.price === lowestPrice && sortMode === 'lowest'

                  return (
                    <article
                      key={item.id}
                      className={`rounded-xl border p-3.5 transition-colors sm:p-4 ${isLowest ? 'border-primary/35 bg-primary/[0.035]' : 'border-border/80 bg-card hover:border-primary/25'}`}
                    >
                      <div className="flex items-start justify-between gap-2.5 sm:gap-4">
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="font-semibold">{item.retailer_name}</h4>
                            {isLowest && <Badge>Lowest recorded price</Badge>}
                            {item.availability && (
                              <Badge variant="outline">{item.availability}</Badge>
                            )}
                            <Badge variant="outline" className={freshness.className}>
                              {freshness.label}
                            </Badge>
                          </div>
                          <p className="text-muted-foreground flex items-start gap-1.5 text-sm leading-5">
                            <Truck size={15} className="mt-0.5 shrink-0" />
                            <span>
                              {item.shipping_information ||
                                'Shipping estimate unavailable — check the retailer checkout for delivery costs.'}
                            </span>
                          </p>
                          {item.retail_price !== null && item.retail_price > item.price && (
                            <p className="text-muted-foreground text-xs">
                              Regular price:{' '}
                              <span className="line-through">
                                {formatProductPrice(item.retail_price, item.currency)}
                              </span>
                            </p>
                          )}
                          <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
                            <Clock3 size={13} /> Price recorded {recordedLabel}
                            {ageInDays !== null && ageInDays > 0
                              ? ` · ${ageInDays} ${ageInDays === 1 ? 'day' : 'days'} ago`
                              : ''}
                          </p>
                        </div>
                        <div className="border-border/70 flex w-[116px] shrink-0 flex-col items-end justify-start gap-2 border-l pl-2.5 sm:w-auto sm:min-w-32 sm:justify-center sm:border-0 sm:pl-0">
                          <div className="text-right">
                            <p className="text-muted-foreground text-[10px] font-medium tracking-wide uppercase">
                              Item price
                            </p>
                            <p className="mt-0.5 text-lg font-bold tracking-tight tabular-nums sm:text-xl">
                              {formatProductPrice(item.price, item.currency)}
                            </p>
                          </div>
                          {item.product_url ? (
                            <a
                              href={item.product_url}
                              onClick={() =>
                                trackAffiliateClick({
                                  product_id: productId,
                                  retailer: item.retailer_name,
                                  placement: 'product_comparison',
                                })
                              }
                              target="_blank"
                              rel="noopener noreferrer sponsored"
                              aria-label={`View ${item.retailer_name} offer`}
                              className="bg-primary text-primary-foreground focus-visible:outline-ring inline-flex w-full shrink-0 items-center justify-center gap-1 rounded-lg px-2.5 py-2 text-xs font-semibold transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 sm:w-auto sm:px-3 sm:text-sm"
                            >
                              View offer <ArrowUpRight size={15} />
                            </a>
                          ) : (
                            <span className="text-muted-foreground text-xs">No retailer link</span>
                          )}
                        </div>
                      </div>
                      {item.product_url && (
                        <p className="text-muted-foreground mt-2 text-[11px]">
                          Worthly may earn a commission from eligible purchases.
                        </p>
                      )}
                    </article>
                  )
                })}
              </section>
            )
          })}

        {!loading && !error && visiblePrices.length > 0 && (
          <p className="border-border/70 text-muted-foreground border-t pt-3 text-xs leading-5">
            Lowest recorded prices compare stored item prices only within the same currency; they
            are not live price guarantees. Shipping and other checkout fees are not included in the
            ranking. Records more than 30 days old are flagged for review. The recorded date is when
            Worthly stored the price, not necessarily when the retailer last verified it. Confirm
            price, availability, and delivery cost at checkout.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

export default ProductPriceComparison
