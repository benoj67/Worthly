import { useEffect, useState } from 'react'
import {
  getProductPrices,
  type ProductPrice,
} from './api/prices'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from './components/ui/card'
import { Badge } from './components/ui/badge'
import { trackAffiliateClick } from './api/products'
import { ArrowUpRight, Clock3, Truck } from 'lucide-react'

type Props = {
  productId: number
}

function formatPrice(amount: number, currency: string) {
  return new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency,
  }).format(Number(amount))
}

function getAgeInDays(recordedAt: string) {
  const timestamp = new Date(recordedAt).getTime()
  if (Number.isNaN(timestamp)) return null
  return Math.max(0, Math.floor((Date.now() - timestamp) / 86_400_000))
}

function getFreshness(recordedAt: string) {
  const timestamp = new Date(recordedAt).getTime()
  if (Number.isNaN(timestamp)) return { label: 'Date unavailable', className: 'border-border text-muted-foreground' }

  const ageInDays = Math.max(0, Math.floor((Date.now() - timestamp) / 86_400_000))
  if (ageInDays <= 7) {
    return {
      label: ageInDays === 0 ? 'Recorded today' : `Recorded ${ageInDays}d ago`,
      className: 'border-emerald-500/35 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300',
    }
  }
  if (ageInDays <= 30) {
    return {
      label: `Recorded ${ageInDays}d ago`,
      className: 'border-amber-500/40 bg-amber-500/5 text-amber-700 dark:text-amber-300',
    }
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

  useEffect(() => {
    let cancelled = false

    async function loadPrices() {
      try {
        setLoading(true)
        setError('')
        const data = await getProductPrices(productId)
        if (!cancelled) setPrices(data)
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load retailer prices')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void loadPrices()
    return () => {
      cancelled = true
    }
  }, [productId])

  const offersByCurrency = new Map<string, ProductPrice[]>()
  for (const item of prices) {
    const offers = offersByCurrency.get(item.currency) || []
    offers.push(item)
    offersByCurrency.set(item.currency, offers)
  }

  const currencyGroups = Array.from(offersByCurrency.entries())
    .sort(([currencyA], [currencyB]) => currencyA.localeCompare(currencyB))
    .map(([currency, offers]) => ({
      currency,
      offers: [...offers].sort((a, b) => a.price - b.price || a.retailer_name.localeCompare(b.retailer_name)),
    }))

  return (
    <Card className="h-full border-0 shadow-none ring-0">
      <CardHeader className="px-0 pt-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Compare retailers</CardTitle>
            <CardDescription className="mt-1">
              Recorded retailer prices, ranked within each currency. Confirm the current price and delivery cost at checkout.
            </CardDescription>
          </div>
          {!loading && !error && prices.length > 0 && (
            <Badge variant="secondary">{prices.length} {prices.length === 1 ? 'offer' : 'offers'}</Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4 px-0 pb-0">
        {loading && (
          <div className="space-y-3" aria-label="Loading retailer offers" aria-busy="true">
            <div className="h-20 animate-pulse rounded-xl bg-muted" />
            <div className="h-20 animate-pulse rounded-xl bg-muted" />
          </div>
        )}
        {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
        {!loading && !error && prices.length === 0 && (
          <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
            No retailer prices are available yet. Offers will appear here as Worthly adds retailer listings to the catalogue.
          </p>
        )}

        {!loading && !error && currencyGroups.map(({ currency, offers }) => (
          <section key={currency} aria-label={`${currency} retailer offers`} className="space-y-2.5">
            {currencyGroups.length > 1 && (
              <div className="flex items-center justify-between border-b border-border/70 pb-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{currency} offers</h3>
                <span className="text-xs text-muted-foreground">{offers.length} {offers.length === 1 ? 'retailer' : 'retailers'}</span>
              </div>
            )}
            {offers.map((item, index) => {
              const ageInDays = getAgeInDays(item.recorded_at)
              const freshness = getFreshness(item.recorded_at)
              const recordedAt = new Date(item.recorded_at)
              const recordedLabel = Number.isNaN(recordedAt.getTime())
                ? 'Date unavailable'
                : recordedAt.toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' })

              return (
                <article
                  key={item.id}
                  className={`rounded-xl border p-3.5 transition-colors sm:p-4 ${index === 0 ? 'border-primary/35 bg-primary/[0.035]' : 'border-border/80 bg-card hover:border-primary/25'}`}
                >
                  <div className="flex items-start justify-between gap-2.5 sm:gap-4">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-semibold">{item.retailer_name}</h4>
                        {index === 0 && <Badge>Lowest recorded price</Badge>}
                        {item.availability && <Badge variant="outline">{item.availability}</Badge>}
                        <Badge variant="outline" className={freshness.className}>
                          {freshness.label}
                        </Badge>
                      </div>
                      <p className="flex items-start gap-1.5 text-sm leading-5 text-muted-foreground">
                        <Truck size={15} className="mt-0.5 shrink-0" />
                        <span>{item.shipping_information || 'Shipping estimate unavailable — check the retailer checkout for delivery costs.'}</span>
                      </p>
                      {item.retail_price !== null && item.retail_price > item.price && (
                        <p className="text-xs text-muted-foreground">
                          Regular price: <span className="line-through">{formatPrice(item.retail_price, item.currency)}</span>
                        </p>
                      )}
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Clock3 size={13} />
                        Price recorded {recordedLabel}
                        {ageInDays !== null && ageInDays > 0 ? ` · ${ageInDays} ${ageInDays === 1 ? 'day' : 'days'} ago` : ''}
                      </p>
                    </div>

                    <div className="flex w-[116px] shrink-0 flex-col items-end justify-start gap-2 border-l border-border/70 pl-2.5 sm:w-auto sm:min-w-32 sm:justify-center sm:border-0 sm:pl-0">
                      <div className="text-right">
                        <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Item price</p>
                        <p className="mt-0.5 text-lg font-bold tabular-nums tracking-tight sm:text-xl">{formatPrice(item.price, item.currency)}</p>
                      </div>
                      {item.product_url ? (
                        <a
                          href={item.product_url}
                          onClick={() => trackAffiliateClick({ product_id: productId, retailer: item.retailer_name, placement: 'product_comparison' })}
                          target="_blank"
                          rel="noopener noreferrer sponsored"
                          aria-label={`View ${item.retailer_name} offer`}
                          className="inline-flex w-full shrink-0 items-center justify-center gap-1 rounded-lg bg-primary px-2.5 py-2 text-xs font-semibold text-primary-foreground transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:w-auto sm:px-3 sm:text-sm"
                        >
                          View offer <ArrowUpRight size={15} />
                        </a>
                      ) : (
                        <span className="text-xs text-muted-foreground">No retailer link</span>
                      )}
                    </div>
                  </div>
                  {item.product_url && (
                    <p className="mt-2 text-[11px] text-muted-foreground">Worthly may earn a commission from eligible purchases.</p>
                  )}
                </article>
              )
            })}
          </section>
        ))}

        {!loading && !error && prices.length > 0 && (
          <p className="border-t border-border/70 pt-3 text-xs leading-5 text-muted-foreground">
            The lowest recorded price compares stored item prices only within the same currency; it is not a live price guarantee. Shipping and other checkout fees are not included in the ranking. Records more than 30 days old are flagged for review. The recorded date is when Worthly stored the price, not necessarily when the retailer last verified it. Confirm price, availability, and delivery cost at checkout.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

export default ProductPriceComparison
