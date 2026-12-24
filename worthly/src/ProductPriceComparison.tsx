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

type Props = {
  productId: number
}

function formatPrice(amount: number, currency: string) {
  return new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency,
  }).format(Number(amount))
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

  const lowestByCurrency = new Map<string, number>()
  for (const item of prices) {
    const current = lowestByCurrency.get(item.currency)
    if (current === undefined || item.price < current) {
      lowestByCurrency.set(item.currency, item.price)
    }
  }

  return (
    <Card className="h-full border-0 shadow-none ring-0">
      <CardHeader className="px-0 pt-0">
        <CardTitle>Compare retailers</CardTitle>
        <CardDescription>
          Current in-stock offers for this product, grouped by currency.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2.5 px-0 pb-0">
        {loading && <p className="text-sm text-muted-foreground">Loading retailer prices…</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {!loading && !error && prices.length === 0 && (
          <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
            No retailer prices are available yet. Offers will appear here as Worthly adds verified listings from more stores.
          </p>
        )}
        {!loading && !error && prices.map((item) => {
          const isLowest = item.price === lowestByCurrency.get(item.currency)
          const recordedAt = new Date(item.recorded_at)
          const ageInDays = Number.isNaN(recordedAt.getTime())
            ? null
            : Math.floor((Date.now() - recordedAt.getTime()) / 86_400_000)
          const isOlderRecord = ageInDays !== null && ageInDays > 30
          return (
            <div key={item.id} className="flex flex-col gap-3 rounded-xl border border-border/80 bg-card p-3.5 sm:p-4 transition-colors hover:border-primary/30 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold">{item.retailer_name}</p>
                  {isLowest && <Badge variant="secondary">Lowest item price</Badge>}
                  {item.availability && <Badge variant="outline">{item.availability}</Badge>}
                  {isOlderRecord && <Badge variant="outline" className="border-amber-500/40 text-amber-700 dark:text-amber-300">Older price record</Badge>}
                </div>
                <p className="text-sm text-muted-foreground">{item.shipping_information || 'Shipping estimate unavailable — check the retailer checkout for delivery costs.'}</p>
                {item.retail_price !== null && item.retail_price > item.price && (
                  <p className="text-xs text-muted-foreground">
                    Regular price: <span className="line-through">{formatPrice(item.retail_price, item.currency)}</span>
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  Price recorded {Number.isNaN(recordedAt.getTime()) ? 'date unavailable' : recordedAt.toLocaleDateString('en-CA')}
                </p>
              </div>
              <div className="flex shrink-0 items-center justify-between gap-4 sm:flex-col sm:items-end sm:gap-2">
                <div className="text-right"><p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Item price</p><p className="mt-0.5 text-lg font-bold tabular-nums">{formatPrice(item.price, item.currency)}</p></div>
                {item.product_url ? (
                  <>
                    <a
                      href={item.product_url}
                      onClick={() => trackAffiliateClick({ product_id: productId, retailer: item.retailer_name, placement: 'product_comparison' })}
                      target="_blank"
                      rel="noopener noreferrer sponsored"
                      className="text-sm font-medium text-primary underline-offset-4 hover:underline"
                    >
                      View offer ↗
                    </a>
                    <p className="mt-1 text-[11px] text-muted-foreground">Affiliate link: Worthly may earn a commission.</p>
                  </>
                ) : (
                  <span className="text-xs text-muted-foreground">No retailer link</span>
                )}
              </div>
            </div>
          )
        })}
        {!loading && !error && prices.length > 0 && (
          <p className="pt-1 text-xs text-muted-foreground">
            Lowest-price labels compare item prices only, within the same currency. Records older than 30 days are flagged for review. Shipping and other checkout fees are not included in the ranking; check the retailer's checkout total before buying. The recorded date reflects when Worthly stored this price, not necessarily a live retailer verification. Price and availability may change.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

export default ProductPriceComparison
