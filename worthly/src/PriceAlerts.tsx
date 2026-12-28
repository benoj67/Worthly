import { Label } from './components/ui/label'
import { useEffect, useMemo, useState } from 'react'
import { Bell, Trash2, Info } from 'lucide-react'
import type { ApiProduct } from './api/products'
import { Button } from './components/ui/button'
import { Input } from './components/ui/input'
import { Badge } from './components/ui/badge'
import { parsePriceAlerts, persistPriceAlerts, readPriceAlerts } from './lib/priceAlerts'
import type { PriceAlert } from './lib/priceAlerts'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from './components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './components/ui/select'

type PriceAlertsProps = { products: ApiProduct[] }

const STORAGE_WARNING =
  'Your changes are saved for this session, but browser storage is unavailable.'

function PriceAlerts({ products }: PriceAlertsProps) {
  const [alerts, setAlerts] = useState<PriceAlert[]>(() => {
    try {
      return readPriceAlerts(window.localStorage)
    } catch {
      return []
    }
  })
  const [storageWarning, setStorageWarning] = useState('')
  const duplicateProductIds = useMemo(() => {
    const nameCounts = new Map<string, number>()
    for (const product of products) {
      const normalizedName = product.name.trim().toLocaleLowerCase()
      nameCounts.set(normalizedName, (nameCounts.get(normalizedName) ?? 0) + 1)
    }
    return new Set(
      products
        .filter((product) => (nameCounts.get(product.name.trim().toLocaleLowerCase()) ?? 0) > 1)
        .map((product) => product.id),
    )
  }, [products])

  useEffect(() => {
    function syncAlerts(event: StorageEvent) {
      if (event.key !== 'worthly-price-alerts' && event.key !== null) return
      setAlerts(parsePriceAlerts(event.newValue))
    }

    window.addEventListener('storage', syncAlerts)
    return () => window.removeEventListener('storage', syncAlerts)
  }, [])
  const [selectedProduct, setSelectedProduct] = useState('')
  const [targetPrice, setTargetPrice] = useState('')

  function persistAlerts(updated: PriceAlert[]) {
    try {
      const saved = persistPriceAlerts(window.localStorage, updated)
      setStorageWarning(saved ? '' : STORAGE_WARNING)
    } catch {
      setStorageWarning(STORAGE_WARNING)
    }
  }

  function saveAlert() {
    const price = Number(targetPrice)
    const productId = Number(selectedProduct)
    const product = products.find((item) => item.id === productId)
    if (!product || !Number.isFinite(price) || price <= 0) return
    const updated = [
      ...alerts.filter((alert) => alert.productId !== product.id),
      { productId: product.id, productName: product.name, targetPrice: price },
    ]
    setAlerts(updated)
    persistAlerts(updated)
    setSelectedProduct('')
    setTargetPrice('')
  }

  function removeAlert(productId: number | null, productName: string) {
    const updated = alerts.filter((alert) =>
      productId === null
        ? alert.productId !== null || alert.productName !== productName
        : alert.productId !== productId,
    )
    setAlerts(updated)
    persistAlerts(updated)
  }

  return (
    <section id="price-alerts" className="mx-auto max-w-7xl px-5 py-12 lg:px-8">
      <div className="mb-6">
        <p className="text-primary text-xs font-semibold tracking-[0.16em] uppercase">
          Personal tracking
        </p>
        <h2 className="mt-2 text-3xl font-semibold tracking-tight">Price alerts</h2>
        <p className="text-muted-foreground mt-2 max-w-2xl text-sm leading-6">
          Set a target price for products in Worthly's catalogue. Your alert preferences are saved
          in this browser.
        </p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="border-border/80 shadow-sm">
          <CardHeader>
            <CardTitle className="text-base">Create a price target</CardTitle>
            <CardDescription>Choose a product and the price you want to pay.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label className="text-sm font-medium">Product</Label>
              <Select
                value={selectedProduct || null}
                onValueChange={(value: string | null) => setSelectedProduct(value ?? '')}
              >
                <SelectTrigger
                  aria-label="Choose a product for your price alert"
                  className="w-full"
                >
                  <SelectValue placeholder="Choose a product" />
                </SelectTrigger>
                <SelectContent>
                  {products.map((product) => (
                    <SelectItem key={product.id} value={String(product.id)}>
                      {product.name}
                      {duplicateProductIds.has(product.id) && (
                        <span className="text-muted-foreground ml-1 text-xs">
                          · {product.brand || product.category} (#{product.id})
                        </span>
                      )}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className="text-sm font-medium" htmlFor="target-price">
                Target price (CAD)
              </Label>
              <Input
                id="target-price"
                type="number"
                min="0.01"
                step="0.01"
                value={targetPrice}
                onChange={(event) => setTargetPrice(event.target.value)}
                placeholder="e.g. 999.99"
              />
            </div>
            <Button
              onClick={saveAlert}
              disabled={!selectedProduct || !targetPrice || Number(targetPrice) <= 0}
              className="w-full gap-2"
            >
              <Bell size={16} /> Save price target
            </Button>
            {storageWarning && (
              <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
                {storageWarning}
              </p>
            )}
            <div className="bg-muted/60 text-muted-foreground flex items-start gap-2 rounded-xl p-3 text-xs leading-5">
              <Info size={15} className="mt-0.5 shrink-0" /> Alerts are stored locally in this
              browser. Automatic price monitoring and push notifications are not active yet.
            </div>
          </CardContent>
        </Card>
        <Card className="border-border/80 shadow-sm">
          <CardHeader>
            <div className="flex items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base">Your saved targets</CardTitle>
                <CardDescription className="mt-1">
                  Products you want to buy at a lower price.
                </CardDescription>
              </div>
              <Badge variant="secondary">{alerts.length} saved</Badge>
            </div>
          </CardHeader>
          <CardContent>
            {alerts.length === 0 ? (
              <div className="border-border rounded-xl border border-dashed p-8 text-center">
                <Bell size={25} className="text-muted-foreground mx-auto" />
                <p className="mt-3 text-sm font-medium">No price targets yet</p>
                <p className="text-muted-foreground mt-1 text-xs">
                  Your saved targets will appear here.
                </p>
              </div>
            ) : (
              <div className="divide-border divide-y">
                {alerts.map((alert) => (
                  <div
                    key={
                      alert.productId === null
                        ? `legacy:${alert.productName}`
                        : `product:${alert.productId}`
                    }
                    className="flex items-center justify-between gap-4 py-4 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">
                        {alert.productName}
                        {alert.productId !== null && duplicateProductIds.has(alert.productId) && (
                          <span className="text-muted-foreground ml-1 text-xs font-normal">
                            ·{' '}
                            {products.find((product) => product.id === alert.productId)?.brand ||
                              products.find((product) => product.id === alert.productId)
                                ?.category}{' '}
                            (#{alert.productId})
                          </span>
                        )}
                      </p>
                      <p className="text-muted-foreground mt-1 text-sm">
                        Target below{' '}
                        <span className="text-foreground font-semibold">
                          {new Intl.NumberFormat('en-CA', {
                            style: 'currency',
                            currency: 'CAD',
                          }).format(alert.targetPrice)}
                        </span>
                      </p>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => removeAlert(alert.productId, alert.productName)}
                      aria-label={`Remove alert for ${alert.productName}${alert.productId === null ? '' : `, product ${alert.productId}`}`}
                    >
                      <Trash2 size={16} />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </section>
  )
}
export default PriceAlerts
