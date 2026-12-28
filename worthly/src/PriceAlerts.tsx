import { Label } from './components/ui/label'
import { useEffect, useState } from 'react'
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

function PriceAlerts({ products }: PriceAlertsProps) {
  const [alerts, setAlerts] = useState<PriceAlert[]>(() => {
    try {
      return readPriceAlerts(window.localStorage)
    } catch {
      return []
    }
  })
  const [storageWarning, setStorageWarning] = useState('')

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

  function saveAlert() {
    const price = Number(targetPrice)
    if (!selectedProduct || !Number.isFinite(price) || price <= 0) return
    const updated = [
      ...alerts.filter((alert) => alert.productName !== selectedProduct),
      { productName: selectedProduct, targetPrice: price },
    ]
    setAlerts(updated)
    try {
      const saved = persistPriceAlerts(window.localStorage, updated)
      setStorageWarning(
        saved ? '' : 'Your changes are saved for this session, but browser storage is unavailable.',
      )
    } catch {
      setStorageWarning(
        'Your changes are saved for this session, but browser storage is unavailable.',
      )
    }
    setSelectedProduct('')
    setTargetPrice('')
  }

  function removeAlert(productName: string) {
    const updated = alerts.filter((alert) => alert.productName !== productName)
    setAlerts(updated)
    try {
      const saved = persistPriceAlerts(window.localStorage, updated)
      setStorageWarning(
        saved ? '' : 'Your changes are saved for this session, but browser storage is unavailable.',
      )
    } catch {
      setStorageWarning(
        'Your changes are saved for this session, but browser storage is unavailable.',
      )
    }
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
                    <SelectItem key={product.id} value={product.name}>
                      {product.name}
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
              <p role="status" className="text-amber-700 text-xs dark:text-amber-300">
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
                    key={alert.productName}
                    className="flex items-center justify-between gap-4 py-4 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{alert.productName}</p>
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
                      onClick={() => removeAlert(alert.productName)}
                      aria-label={`Remove alert for ${alert.productName}`}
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
